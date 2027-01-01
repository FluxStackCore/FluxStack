/**
 * Gera as páginas no build: HTML e payload `.rsc` de cada endereço conhecido.
 *
 * Entram as páginas de endereço fixo e as dinâmicas com `staticParams`; ficam de fora
 * `cache = false` e `prerender = false`. Uma falha quebra o build com o nome da página.
 *
 * Roda num processo próprio (`bun core/build/prerender.ts`): as páginas podem deixar
 * conexões abertas, e o React precisa nascer em modo de produção.
 */
import { randomBytes } from 'crypto'
import { existsSync } from 'fs'
import { mkdir, rm, writeFile } from 'fs/promises'
import { join } from 'path'
import { pathToFileURL } from 'url'
import { BROWSER_ONLY } from '../dev/hints'
import { actionKeyId } from '../plugins/built-in/rsc/action-key'
import { MemoryPageStore, normalizeCacheKey, type CachedPage, type RscCacheStore } from '../plugins/built-in/rsc/cache'
import { pageCacheRegistry } from '../plugins/built-in/rsc/revalidate'
import { newScope, runInScope } from '../plugins/built-in/rsc/scope'
import { producePage, type RscHandler } from '../plugins/built-in/rsc/serve'
import { prerenderDir, type PrerenderedPage, type PrerenderManifest } from '../plugins/built-in/rsc/prerender'

/** O que o entry RSC buildado exporta. */
export interface RscBundle {
  default: RscHandler
  prerenderPaths?: () => Promise<string[]>
  warnings?: string[]
  /** Arquivo de pages/ que não carregou → o erro. */
  brokenPages?: Record<string, unknown>
}

export interface PrerenderOptions {
  bundle: RscBundle
  rscDir: string
  ttl: number
  maxEntryBytes: number
  timeoutMs?: number
}

/** Página que fica para a visita, e por quê. */
export interface SkippedPage {
  path: string
  reason: string
}

/** Separa, na saída do processo, o resultado do que as páginas escreveram no console. */
export const RESULT_MARK = '@@prerender@@'

const CONCURRENCY = 4
const HINT =
  'Se a página depende de algo que não existe no build (banco, variável de ambiente), exporte ' +
  '`export const prerender = false` na página, ou rode o build com RSC_PRERENDER=false.'

// Nem RSC_PRERENDER=false adianta: em produção a página responderia 500.
const USE_CLIENT_HINT =
  'Uma página importa uma biblioteca de tela (gráfico, editor, mapa) que só funciona no navegador. Mova esse trecho ' +
  "para um arquivo que comece com 'use client' e importe a biblioteca ali."

const LOAD_HINT =
  'O arquivo falhou ao ser importado, antes de montar a página. Se ele precisa de algo que não existe no build (banco, ' +
  'variável de ambiente), leia isso dentro da função da página, ou rode o build com RSC_PRERENDER=false.'

// Desligar a geração só adiaria o erro: o servidor publicado não ligaria. Quem chega aqui não está em config/index.ts, que
// o comando de build lê antes de começar.
const CONFIG_HINT =
  'Corrija o valor no arquivo .env. Exporte essa configuração em config/index.ts, e o build a confere antes de começar.'
const BAD_CONFIG = /^(?:Configuration validation failed|Configuração inválida)/m

const NOT_LOADED = 'não puderam ser carregadas'

const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error))
const onlyInBrowser = (error: unknown) => BROWSER_ONLY.test(messageOf(error))

/** O que fazer com a falha ao gerar as páginas. Numa lista, cada linha é `  página: mensagem`. */
export function failureHint(message: string): string {
  if (message.split('\n').some((line) => onlyInBrowser(line.replace(/^ {2}.*?: /, '')))) return USE_CLIENT_HINT
  if (BAD_CONFIG.test(message)) return CONFIG_HINT
  return message.includes(NOT_LOADED) ? LOAD_HINT : HINT
}

function assertPagesLoaded(broken: [file: string, error: unknown][]): void {
  if (broken.length === 0) return
  const list = broken.map(([file, error]) => `  ${file}: ${messageOf(error)}`)
  throw new Error(`${broken.length} página(s) ${NOT_LOADED}:\n${list.join('\n')}`)
}

/**
 * Build sem gerar as páginas (RSC_PRERENDER=false): só para se uma delas não tem como abrir em produção. O que
 * falta aqui (banco, variável de ambiente) pode existir lá, e vira aviso.
 */
export async function checkPages(load: () => Promise<RscBundle>, timeoutMs = 30_000): Promise<string[]> {
  const bundle = await withTimeout(load(), timeoutMs).catch((error: unknown) => error)
  if (!(bundle && typeof bundle === 'object' && 'default' in bundle)) {
    return [`as páginas não foram conferidas: ${messageOf(bundle)}`]
  }
  const { brokenPages = {}, warnings = [] } = bundle as RscBundle
  const broken = Object.entries(brokenPages)
  assertPagesLoaded(broken.filter(([, error]) => onlyInBrowser(error)))
  return [...warnings, ...broken.map(([file, error]) => `${file} não carregou aqui: ${messageOf(error)}`)]
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout>
  const expired = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`não terminou em ${ms / 1000} s`)), ms)
  })
  return Promise.race([promise, expired]).finally(() => clearTimeout(timer))
}

/** Gera e grava tudo; lança listando cada página que falhou. */
export async function prerenderPages(
  options: PrerenderOptions,
): Promise<{ manifest: PrerenderManifest; skipped: SkippedPage[] }> {
  const { bundle, rscDir, ttl, maxEntryBytes, timeoutMs = 60_000 } = options
  assertPagesLoaded(Object.entries(bundle.brokenPages ?? {}))
  const paths = (await bundle.prerenderPaths?.()) ?? []

  // O prazo efetivo só é conhecido ao guardar: anota o que o cache decidiu.
  const memory = new MemoryPageStore(Infinity)
  const maxAges = new Map<string, number>()
  const store: RscCacheStore = {
    get: (key) => memory.get(key),
    delete: (key) => memory.delete(key),
    set: async (key, value, seconds = 0) => {
      maxAges.set(key, seconds)
      await memory.set(key, value, seconds)
    },
  }
  pageCacheRegistry.configure({ store: () => store, ttl })

  async function render(url: string): Promise<CachedPage | SkippedPage> {
    const scope = newScope()
    const page = await runInScope(scope, () =>
      withTimeout(
        producePage(new Request(`http://localhost${url}`), bundle.default, {
          store,
          registry: pageCacheRegistry,
          cacheEnabled: true,
          whole: true,
          ttl,
          swr: 0,
          browserMaxAge: 0,
          maxEntryBytes: Infinity,
          sessionCookie: '',
        }),
        timeoutMs,
      ),
    ).catch((error: unknown) => {
      // Em produção o React troca a mensagem por um texto genérico; a original está no escopo.
      throw scope.errors[0] ?? error
    })
    if (scope.errors.length > 0) throw scope.errors[0]
    if (page instanceof Response) {
      if (page.status >= 500) throw new Error(`respondeu com status ${page.status}`)
      // notFound() e redirect() são respostas válidas, só não se guardam.
      return {
        path: url,
        reason: page.status === 200 ? 'não pode ser guardada' : `respondeu com status ${page.status}`,
      }
    }
    if (!maxAges.has(normalizeCacheKey(url).key)) throw new Error('um dado usado por ela não pôde ser guardado')
    return page
  }

  const buildId = `${Date.now().toString(36)}-${randomBytes(4).toString('hex')}`
  const dir = prerenderDir(rscDir)
  await rm(dir, { recursive: true, force: true })
  await mkdir(join(dir, buildId), { recursive: true })

  const pages: PrerenderedPage[] = []
  const failures: string[] = []
  const skipped: SkippedPage[] = []
  const queue = [...paths.entries()]
  const worker = async () => {
    for (let next = queue.shift(); next; next = queue.shift()) {
      const [index, path] = next
      try {
        const html = await render(path)
        const rsc = 'reason' in html ? html : await render(`${path}.rsc`)
        if ('reason' in html || 'reason' in rsc) {
          const { reason } = 'reason' in html ? html : (rsc as SkippedPage)
          skipped.push({ path, reason })
          continue
        }
        const files = [
          { url: path, file: `${index}.html`, page: html },
          { url: `${path}.rsc`, file: `${index}.rsc`, page: rsc },
        ]
        if (files.some(({ page }) => Buffer.byteLength(page.html) > maxEntryBytes)) {
          skipped.push({ path, reason: 'maior que RSC_CACHE_MAX_ENTRY_BYTES' })
          continue
        }
        for (const { url, file, page } of files) {
          const { html, contentType, tags, createdAt, ttl: pageTtl, dataTtl, parts } = page
          const { key } = normalizeCacheKey(url)
          await writeFile(join(dir, buildId, file), html)
          pages.push({
            key,
            file,
            contentType,
            tags,
            createdAt,
            ttl: pageTtl,
            dataTtl,
            parts,
            maxAge: maxAges.get(key) ?? 0,
          })
        }
      } catch (error) {
        failures.push(`  ${path}: ${messageOf(error)}`)
      }
    }
  }
  await Promise.all(Array.from({ length: CONCURRENCY }, worker))
  if (failures.length > 0) {
    await rm(dir, { recursive: true, force: true })
    throw new Error(`${failures.length} página(s) não puderam ser geradas:\n${failures.join('\n')}`)
  }

  const manifest: PrerenderManifest = { buildId, actionKeyId: actionKeyId(), pages }
  await writeFile(join(dir, 'manifest.json'), JSON.stringify(manifest))
  return { manifest, skipped }
}

if (import.meta.main) {
  // O runtime usa o mesmo caminho (rscPlugin).
  const rscDir = join(process.cwd(), 'app', 'client', 'dist', 'rsc')
  const entry = join(rscDir, 'index.js')
  const load = () => import(pathToFileURL(entry).href) as Promise<RscBundle>
  const listed = (warnings: string[]) => warnings.map((warning) => `\n  Aviso: ${warning}`).join('')
  try {
    if (!existsSync(entry)) throw new Error(`build RSC não encontrado em ${entry}`)
    if (process.argv.includes('--check')) {
      console.log(`${RESULT_MARK}Páginas não geradas (RSC_PRERENDER=false)${listed(await checkPages(load))}`)
      process.exit(0)
    }
    const { pluginsConfig } = await import('../config/system/index')
    const bundle = await load()
    const { manifest, skipped } = await prerenderPages({
      bundle,
      rscDir,
      ttl: pluginsConfig.rscCacheTtl,
      maxEntryBytes: pluginsConfig.rscCacheMaxEntryBytes,
    })
    const left = skipped.map(({ path, reason }) => `\n  ${path}: fica para a visita, ${reason}`)
    const warnings = listed(bundle.warnings ?? [])
    const count = `${manifest.pages.length / 2} página(s) gerada(s) em ${(performance.now() / 1000).toFixed(2)}s`
    console.log(`${RESULT_MARK}${count}${left.join('')}${warnings}`)
    process.exit(0)
  } catch (error) {
    // Só a mensagem: a pilha é do bundle minificado.
    console.log(`${RESULT_MARK}${messageOf(error)}\n${failureHint(messageOf(error))}`)
    process.exit(1)
  }
}
