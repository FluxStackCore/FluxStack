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
import { MemoryPageStore, normalizeCacheKey, type CachedPage, type RscCacheStore } from '../plugins/built-in/rsc/cache'
import { pageCacheRegistry } from '../plugins/built-in/rsc/revalidate'
import { newScope, runInScope } from '../plugins/built-in/rsc/scope'
import { producePage, type RscHandler } from '../plugins/built-in/rsc/serve'
import {
  HOOKS_HASH_PLACEHOLDER, prerenderDir, type PrerenderedPage, type PrerenderManifest,
} from '../plugins/built-in/rsc/prerender'

/** O que o entry RSC buildado exporta. */
export interface RscBundle {
  default: RscHandler
  prerenderPaths?: () => Promise<string[]>
}

export interface PrerenderOptions {
  bundle: RscBundle
  rscDir: string
  ttl: number
  maxEntryBytes: number
  timeoutMs?: number
}

/** Separa, na saída do processo, o resultado do que as páginas escreveram no console. */
export const RESULT_MARK = '@@prerender@@'

const CONCURRENCY = 4
const HINT =
  'Se a página depende de algo que não existe no build (banco, variável de ambiente), exporte ' +
  '`export const prerender = false` na página, ou rode o build com RSC_PRERENDER=false.'

const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error))

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout>
  const expired = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`não terminou em ${ms / 1000} s`)), ms)
  })
  return Promise.race([promise, expired]).finally(() => clearTimeout(timer))
}

/** Gera e grava tudo; lança listando cada página que falhou. */
export async function prerenderPages(options: PrerenderOptions): Promise<{ manifest: PrerenderManifest; skipped: string[] }> {
  const { bundle, rscDir, ttl, maxEntryBytes, timeoutMs = 60_000 } = options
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

  async function render(url: string): Promise<CachedPage> {
    const scope = newScope()
    const page = await runInScope(scope, () => withTimeout(producePage(new Request(`http://localhost${url}`), bundle.default, {
      store, registry: pageCacheRegistry, cacheEnabled: true, ttl, swr: 0, browserMaxAge: 0,
      maxEntryBytes: Infinity, sessionCookie: '',
      handlerHeaders: { 'x-plugin-hooks-hash': HOOKS_HASH_PLACEHOLDER },
    }), timeoutMs)).catch((error: unknown) => {
      // Em produção o React troca a mensagem por um texto genérico; a original está no escopo.
      throw scope.errors[0] ?? error
    })
    if (scope.errors.length > 0) throw scope.errors[0]
    if (page instanceof Response) throw new Error(`respondeu com status ${page.status}`)
    if (!maxAges.has(normalizeCacheKey(url).key)) throw new Error('um dado usado por ela não pôde ser guardado')
    return page
  }

  const buildId = `${Date.now().toString(36)}-${randomBytes(4).toString('hex')}`
  const dir = prerenderDir(rscDir)
  await rm(dir, { recursive: true, force: true })
  await mkdir(join(dir, buildId), { recursive: true })

  const pages: PrerenderedPage[] = []
  const failures: string[] = []
  const skipped: string[] = []
  const queue = [...paths.entries()]
  const worker = async () => {
    for (let next = queue.shift(); next; next = queue.shift()) {
      const [index, path] = next
      try {
        const files = [
          { url: path, file: `${index}.html`, page: await render(path) },
          { url: `${path}.rsc`, file: `${index}.rsc`, page: await render(`${path}.rsc`) },
        ]
        if (files.some(({ page }) => Buffer.byteLength(page.html) > maxEntryBytes)) {
          skipped.push(path)
          continue
        }
        for (const { url, file, page } of files) {
          const { html, contentType, tags, createdAt, ttl: pageTtl, dataTtl } = page
          const { key } = normalizeCacheKey(url)
          await writeFile(join(dir, buildId, file), html)
          pages.push({ key, file, contentType, tags, createdAt, ttl: pageTtl, dataTtl, maxAge: maxAges.get(key) ?? 0 })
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

  const manifest: PrerenderManifest = { buildId, pages }
  await writeFile(join(dir, 'manifest.json'), JSON.stringify(manifest))
  return { manifest, skipped }
}

if (import.meta.main) {
  // O runtime usa o mesmo caminho (rscPlugin).
  const rscDir = join(process.cwd(), 'app', 'client', 'dist', 'rsc')
  const entry = join(rscDir, 'index.js')
  try {
    if (!existsSync(entry)) throw new Error(`build RSC não encontrado em ${entry}`)
    const { pluginsConfig } = await import('@config')
    const bundle = await import(pathToFileURL(entry).href) as RscBundle
    const { manifest, skipped } = await prerenderPages({
      bundle, rscDir, ttl: pluginsConfig.rscCacheTtl, maxEntryBytes: pluginsConfig.rscCacheMaxEntryBytes,
    })
    const large = skipped.map((path) => `\n  ${path}: fora, maior que RSC_CACHE_MAX_ENTRY_BYTES`)
    console.log(`${RESULT_MARK}${manifest.pages.length / 2} página(s) gerada(s)${large.join('')}`)
    process.exit(0)
  } catch (error) {
    // Só a mensagem: a pilha é do bundle minificado.
    console.log(`${RESULT_MARK}${messageOf(error)}\n${HINT}`)
    process.exit(1)
  }
}
