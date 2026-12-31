/**
 * Páginas geradas no build (ver core/build/prerender.ts, que as grava).
 *
 * Em produção elas são uma camada ATRÁS do driver: sem cópia guardada, a página do
 * build responde na hora, sem render, e é remontada em segundo plano. A remontagem
 * existe porque o dado pode ter mudado entre o build e agora (um container novo não
 * conhece as invalidações do anterior). Invalidar ou guardar uma versão nova aposenta
 * a do build.
 *
 * O id do build entra em toda chave guardada, então um deploy novo com o mesmo Redis
 * ou disco nunca lê página do anterior. As marcas de invalidação não levam o id: valem
 * para as duas versões durante a troca.
 */
import { existsSync, readFileSync, statSync } from 'fs'
import { readFile } from 'fs/promises'
import { join } from 'path'
import { makeCachedPage, PAGE_CACHE_PREFIX, type CachedPage, type RscCacheStore } from './cache'
import { DATA_CACHE_PREFIX, PATH_MARK_PREFIX, TAG_MARK_PREFIX, pathOf } from './revalidate'

/**
 * No build os plugins não estão registrados, então o hash dos hooks deles é trocado
 * ao servir. Mesmo tamanho do real: o payload RSC pode ter trechos com tamanho declarado.
 */
export const HOOKS_HASH_PLACEHOLDER = `sha256-${'0'.repeat(64)}`

/** Prazo (s) do que "não vence": num driver persistente, limpa o que era de builds antigos. */
const MAX_AGE = 30 * 24 * 3600

export interface PrerenderedPage
  extends Pick<CachedPage, 'contentType' | 'tags' | 'createdAt' | 'ttl' | 'dataTtl' | 'parts'> {
  /** Chave no cache (`rsc:page:html:/blog`). */
  key: string
  file: string
  /** Prazo (s) da cópia; 0 = só sai por invalidação. */
  maxAge: number
}

export interface PrerenderManifest {
  buildId: string
  /** Chave que cifrou os valores das Server Actions nas páginas (ver action-key.ts). */
  actionKeyId?: string
  pages: PrerenderedPage[]
}

/** Fica dentro de dist/rsc: todo build do Vite esvazia a pasta. */
export const prerenderDir = (rscDir: string) => join(rscDir, 'prerender')

export function readPrerenderManifest(rscDir: string): PrerenderManifest {
  const file = join(prerenderDir(rscDir), 'manifest.json')
  if (existsSync(file)) return JSON.parse(readFileSync(file, 'utf8')) as PrerenderManifest
  // Build feito só pelo Vite, ou servidor sem páginas: identifica pelo arquivo gerado.
  const output = [join(rscDir, 'index.js'), process.argv[1] ?? ''].find((path) => existsSync(path))
  return { buildId: output ? statSync(output).mtimeMs.toString(36) : 'sem-build', pages: [] }
}

export interface BuildStoreOptions {
  rscDir: string
  manifest: PrerenderManifest
  hooksHash: () => string
}

/** O driver, visto por um build: chaves próprias e as páginas geradas como reserva. */
export function createBuildStore(
  driver: RscCacheStore,
  { rscDir, manifest, hooksHash }: BuildStoreOptions,
): RscCacheStore {
  const { buildId } = manifest
  const startedAt = Date.now()
  const pages = new Map(manifest.pages.map((page) => [page.key, page]))
  const ownKey = (key: string) =>
    key.startsWith(PAGE_CACHE_PREFIX) || key.startsWith(DATA_CACHE_PREFIX) ? `${key}@${buildId}` : key

  async function fromBuild(key: string): Promise<CachedPage | null> {
    const page = pages.get(key)
    // O prazo conta de quando o servidor ligou.
    if (!page || (page.maxAge > 0 && Date.now() > startedAt + page.maxAge * 1000)) return null
    // A pasta leva o id do build: trocada por outro build em uso, o arquivo só não existe.
    const text = await readFile(join(prerenderDir(rscDir), buildId, page.file), 'utf8').catch(() => null)
    if (text === null) return null
    const { contentType, tags, createdAt, ttl, dataTtl, parts } = page
    const body = text.replaceAll(HOOKS_HASH_PLACEHOLDER, hooksHash())
    return { ...makeCachedPage(body, contentType), tags, createdAt, ttl, dataTtl, parts, provisional: true }
  }

  return {
    async get<T>(key: string) {
      return (await driver.get<T>(ownKey(key))) ?? ((await fromBuild(key)) as T | null)
    },
    async set(key, value, ttl) {
      const own = ownKey(key)
      await driver.set(own, value, ttl || (own === key ? 0 : MAX_AGE))
      pages.delete(key)
      // Invalidada: a do build não volta, mesmo que o driver descarte a marca depois.
      for (const page of pages.values()) {
        const byTag = page.tags?.some((tag) => key === TAG_MARK_PREFIX + tag)
        if (byTag || key === PATH_MARK_PREFIX + pathOf(page.key)) pages.delete(page.key)
      }
    },
    async delete(key) {
      const existed = pages.delete(key)
      return (await driver.delete(ownKey(key))) || existed
    },
  }
}
