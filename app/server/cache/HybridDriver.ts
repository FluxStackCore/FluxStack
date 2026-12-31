/**
 * FluxStack Cache - Hybrid Driver — EXEMPLO de CacheDriver.
 *
 * Três camadas, como caches de produção de alto volume:
 *
 *   1. ÍNDICE em memória  — `keyHash → expiresAt`. Existência/expiração não tocam
 *      o disco (rápido; a RAM só guarda metadados leves).
 *   2. CONTEÚDO em disco  — o valor (potencialmente grande) vive em arquivo, então
 *      o cache pode ser enorme e sobreviver a restart.
 *   3. JANELA QUENTE (LRU) — pequeno cache de leitura em RAM: ao ler do disco, o
 *      valor fica "quente", evitando reler o disco a cada hit (read-through).
 *
 * Performance & confiabilidade:
 * - I/O ASSÍNCRONO (fs/promises) — não bloqueia o event loop.
 * - Escrita ATÔMICA (tmp + rename) — crash no meio nunca corrompe o arquivo.
 * - Hash da key calculado UMA vez por operação (sha256 não é grátis).
 * - O índice usa o keyHash como chave (mesmo do nome de arquivo) → zero recálculo
 *   no delete/gc.
 *
 * Só um EXEMPLO do contrato — cada dev escolhe/implementa o que quiser.
 */

import { createHash, randomBytes } from 'crypto'
import { join } from 'path'
import { mkdirSync, readdirSync, readFileSync, statSync } from 'fs'
import { readFile, writeFile, rename, unlink, rm } from 'fs/promises'
import { cacheConfig } from '@config/system/cache.config'
import type { CacheDriver } from './contracts'
import { KeyedQueue } from './KeyedQueue'
import { LruMap } from './LruMap'

interface DiskEntry<T = unknown> {
  value: T
  expiresAt: number | null
}

export interface HybridCacheOptions {
  /** Diretório do conteúdo em disco. Default: '.cache/hybrid'. */
  dir?: string
  /** Tamanho da janela quente (itens mantidos em RAM após leitura). Default: 100. */
  hotSize?: number
  /** Bytes estimados da janela quente. 0 = sem teto. Default: CACHE_MAX_BYTES (32 MB). */
  hotMaxBytes?: number
  /** Intervalo do GC do índice/disco em ms. Default: 60000. */
  gcIntervalMs?: number
  /**
   * Teto de entradas no disco. Ao passar, sai a gravada há mais tempo. Sem isto (ou 0) não há teto: o que
   * vence é apagado, mas entradas sem prazo, ou com prazo longo e chaves demais, se acumulam.
   */
  maxEntries?: number
}

export class HybridCacheDriver implements CacheDriver {
  private dir: string
  private hotSize: number
  private maxEntries: number
  /** Índice leve em RAM: keyHash → expiração (null = sem expiração), da gravada há mais tempo à mais recente. */
  private index = new Map<string, number | null>()
  /** Janela quente (LRU): keyHash → valor já lido do disco. */
  private hot: LruMap<unknown>
  private gcTimer: ReturnType<typeof setInterval> | null = null
  private increments = new KeyedQueue()

  constructor(opts: HybridCacheOptions = {}) {
    this.dir = opts.dir ?? join(process.cwd(), '.cache', 'hybrid')
    this.hotSize = opts.hotSize ?? 100
    this.maxEntries = opts.maxEntries ?? 0
    this.hot = new LruMap(this.hotSize, opts.hotMaxBytes ?? cacheConfig.maxBytes)
    mkdirSync(this.dir, { recursive: true })
    this.rebuildIndex() // recupera o índice de um cache em disco preexistente (sync, 1x no boot)
    this.trim().catch(() => {})
    this.gcTimer = setInterval(() => {
      this.gc().catch(() => {})
    }, opts.gcIntervalMs ?? 60_000)
    this.gcTimer.unref?.()
  }

  /** Hash da key (= nome do arquivo, sem extensão, = chave do índice). */
  private hash(key: string): string {
    return createHash('sha256').update(key).digest('hex')
  }
  private pathForHash(h: string): string {
    return join(this.dir, `${h}.json`)
  }

  /** Reconstrói o índice a partir dos arquivos no disco (persistência). */
  private rebuildIndex(): void {
    let files: string[]
    try {
      files = readdirSync(this.dir)
    } catch {
      return
    }
    const found: { hash: string; expiresAt: number | null; writtenAt: number }[] = []
    for (const f of files) {
      if (!f.endsWith('.json')) continue
      try {
        const file = join(this.dir, f)
        const entry = JSON.parse(readFileSync(file, 'utf8')) as DiskEntry
        // nome do arquivo = keyHash
        found.push({ hash: f.slice(0, -5), expiresAt: entry.expiresAt, writtenAt: statSync(file).mtimeMs })
      } catch {
        /* ignora arquivo inválido */
      }
    }
    // Na ordem em que foram gravadas: é a que o teto usa para escolher quem sai.
    for (const { hash, expiresAt } of found.sort((a, b) => a.writtenAt - b.writtenAt)) this.index.set(hash, expiresAt)
  }

  /**
   * Acima do teto, apaga as gravadas há mais tempo (índice, janela quente e arquivo). Por ordem de gravação, uma
   * marca de invalidação (`rsc:tag:*`) só sai depois de tudo o que foi gravado antes dela, e nada velho volta a valer.
   */
  private async trim(): Promise<void> {
    if (this.maxEntries <= 0) return
    const excess = this.index.size - this.maxEntries
    if (excess <= 0) return
    const oldest = [...this.index.keys()].slice(0, excess)
    await Promise.all(oldest.map((h) => this.dropHash(h)))
  }

  /** Promove um valor à janela quente. */
  private touchHot(h: string, value: unknown): void {
    if (this.hotSize > 0) this.hot.set(h, value)
  }

  private isExpired(expiresAt: number | null): boolean {
    return expiresAt !== null && Date.now() > expiresAt
  }

  /** Remoção por hash (delete/gc reusam — sem recalcular o hash). */
  private async dropHash(h: string): Promise<boolean> {
    const existed = this.index.delete(h)
    this.hot.delete(h)
    await unlink(this.pathForHash(h)).catch(() => {})
    return existed
  }

  async get<T = unknown>(key: string): Promise<T | null> {
    const h = this.hash(key)
    // 1. Índice em memória decide existência/expiração sem tocar disco.
    if (!this.index.has(h)) return null
    if (this.isExpired(this.index.get(h)!)) {
      await this.dropHash(h)
      return null
    }
    // 2. Janela quente: hit em RAM evita ler o disco.
    if (this.hot.has(h)) return this.hot.get(h) as T
    // 3. Lê do disco (1 syscall) e aquece.
    let raw: string
    try {
      raw = await readFile(this.pathForHash(h), 'utf8')
    } catch {
      this.index.delete(h) // sumiu do disco — limpa o índice
      return null
    }
    try {
      const entry = JSON.parse(raw) as DiskEntry<T>
      if (this.isExpired(entry.expiresAt)) {
        await this.dropHash(h)
        return null
      }
      this.touchHot(h, entry.value)
      return entry.value
    } catch {
      await this.dropHash(h) // corrompido
      return null
    }
  }

  async set<T = unknown>(key: string, value: T, ttlSeconds?: number): Promise<void> {
    const expiresAt = ttlSeconds && ttlSeconds > 0 ? Date.now() + ttlSeconds * 1000 : null
    await this.writeEntry(this.hash(key), { value, expiresAt })
  }

  private async writeEntry(h: string, { value, expiresAt }: DiskEntry): Promise<void> {
    const data = JSON.stringify({ value, expiresAt })
    const file = this.pathForHash(h)
    const tmp = `${file}.${randomBytes(6).toString('hex')}.tmp`
    try {
      await writeFile(tmp, data, 'utf8')
      await rename(tmp, file) // atômico
    } catch (err) {
      await unlink(tmp).catch(() => {})
      throw err
    }
    // Regravada, volta para o fim da fila: o teto tira primeiro quem foi gravada há mais tempo.
    this.index.delete(h)
    this.index.set(h, expiresAt)
    this.touchHot(h, value)
    await this.trim()
  }

  async has(key: string): Promise<boolean> {
    const h = this.hash(key)
    // Caminho rápido: índice + janela quente sem tocar disco.
    if (!this.index.has(h)) return false
    if (this.isExpired(this.index.get(h)!)) {
      await this.dropHash(h)
      return false
    }
    if (this.hot.has(h)) return true
    return (await this.get(key)) !== null
  }

  async delete(key: string): Promise<boolean> {
    return this.dropHash(this.hash(key))
  }

  async flush(): Promise<void> {
    this.index.clear()
    this.hot.clear()
    await rm(this.dir, { recursive: true, force: true }).catch(() => {})
    mkdirSync(this.dir, { recursive: true })
  }

  /** Um de cada vez por chave, e o prazo continua o de quem a criou. */
  increment(key: string, amount = 1): Promise<number> {
    return this.increments.run(key, async () => {
      const h = this.hash(key)
      const current = await this.get<number>(key)
      const value = (current ?? 0) + amount
      await this.writeEntry(h, { value, expiresAt: current === null ? null : (this.index.get(h) ?? null) })
      return value
    })
  }

  async decrement(key: string, amount = 1): Promise<number> {
    return this.increment(key, -amount)
  }

  async remember<T = unknown>(key: string, ttlSeconds: number, callback: () => Promise<T>): Promise<T> {
    const cached = await this.get<T>(key)
    if (cached !== null) return cached
    const value = await callback()
    await this.set(key, value, ttlSeconds)
    return value
  }

  /** Limpa expirados (índice + janela quente + disco). Usa o keyHash do índice. */
  async gc(): Promise<void> {
    const now = Date.now()
    const expired: string[] = []
    for (const [h, expiresAt] of this.index) {
      if (expiresAt !== null && now > expiresAt) expired.push(h)
    }
    await Promise.all(expired.map((h) => this.dropHash(h)))
    // A janela quente referencia hashes; remove os que saíram do índice.
    for (const h of this.hot.keys()) if (!this.index.has(h)) this.hot.delete(h)
  }

  /** Para testes/diagnóstico. */
  get indexSize(): number {
    return this.index.size
  }
  get hotCount(): number {
    return this.hot.size
  }

  destroy(): void {
    if (this.gcTimer) {
      clearInterval(this.gcTimer)
      this.gcTimer = null
    }
  }
}
