// Páginas geradas no build e servidas pela produção sem render.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { mkdtempSync, readdirSync, rmSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { prerenderPages, type RscBundle } from '@core/build/prerender'
import { MemoryPageStore, PAGE_CACHE_PREFIX, type RscCacheStore } from '@core/plugins/built-in/rsc/cache'
import {
  HOOKS_HASH_PLACEHOLDER,
  createBuildStore,
  prerenderDir,
  readPrerenderManifest,
} from '@core/plugins/built-in/rsc/prerender'
import { PageCacheRegistry, pageCacheRegistry } from '@core/plugins/built-in/rsc/revalidate'
import { currentScope, reportRenderError } from '@core/plugins/built-in/rsc/scope'
import { producePage, servePage, type ServePageOptions } from '@core/plugins/built-in/rsc/serve'
import { WHOLE_HEADER } from '@core/utils/rsc-action'
import { notFoundError } from '@core/utils/control-flow'
import { cached } from '@server/cache'

const HASH = `sha256-${'a'.repeat(64)}`
let rscDir: string
let db: string
let renders: number
let status: number
const getPosts = cached(async () => db, { key: 'prerender-posts', tags: ['posts'] })

const handler = async (request: Request) => {
  renders++
  const { pathname } = new URL(request.url)
  const body = `${pathname} ${await getPosts()} ${request.headers.get('x-plugin-hooks-hash')}`
  return new Response(body, { status, headers: { 'Content-Type': 'text/html' } })
}
const bundle = (over: Partial<RscBundle> = {}): RscBundle => ({
  default: handler,
  prerenderPaths: async () => ['/', '/blog/a'],
  ...over,
})
const build = (over?: Partial<RscBundle>, timeoutMs?: number) =>
  prerenderPages({ bundle: bundle(over), rscDir, ttl: 60, maxEntryBytes: 1000, ...(timeoutMs ? { timeoutMs } : {}) })

/** Liga um "servidor" sobre o build atual. */
function boot(driver: RscCacheStore = new MemoryPageStore()) {
  const store = createBuildStore(driver, { rscDir, manifest: readPrerenderManifest(rscDir), hooksHash: () => HASH })
  const opts: ServePageOptions = {
    store,
    registry: pageCacheRegistry,
    cacheEnabled: true,
    ttl: 60,
    swr: 60,
    browserMaxAge: 0,
    maxEntryBytes: 1000,
    sessionCookie: 's',
    handlerHeaders: { 'x-plugin-hooks-hash': HASH },
  }
  pageCacheRegistry.configure({
    store: () => store,
    rebuild: (key) =>
      producePage(new Request(`http://localhost${key.slice(`${PAGE_CACHE_PREFIX}html:`.length)}`), handler, opts),
  })
  renders = 0
  return async (path: string) => (await servePage(new Request(`http://localhost${path}`), handler, opts)).text()
}

beforeEach(() => {
  rscDir = mkdtempSync(join(tmpdir(), 'flux-pre-'))
  db = 'v1'
  status = 200
})
afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
  pageCacheRegistry.configure(null)
  rmSync(rscDir, { recursive: true, force: true })
})

describe('build', () => {
  it('grava HTML e .rsc, com as tags e o prazo dos dados usados', async () => {
    const { manifest } = await build()
    expect(manifest.pages.map((p) => p.key).sort()).toEqual(
      ['html:/', 'html:/blog/a', 'rsc:/', 'rsc:/blog/a'].map((k) => PAGE_CACHE_PREFIX + k),
    )
    expect(manifest.pages[0]).toMatchObject({ tags: ['posts'], maxAge: 60 })
    expect(readdirSync(join(prerenderDir(rscDir), manifest.buildId))).toHaveLength(4)
  })

  it('página com parte pessoal: o build guarda o que falta, e o servidor a serve com a parte de quem pediu', async () => {
    const part = { id: 'cart:1', name: 'cart', props: '{"currency":"BRL"}' }
    const withPart = async (request: Request) => {
      currentScope()?.parts.set(part.id, part)
      const html = new URL(request.url).pathname.endsWith('.rsc') ? 'payload' : '<html><body>loja</body></html>'
      return new Response(html, { headers: { 'Content-Type': 'text/html' } })
    }
    const { manifest } = await build({ default: withPart, prerenderPaths: async () => ['/loja'] })
    expect(manifest.pages.map(({ parts }) => parts)).toEqual([[part], [part]])

    const store = createBuildStore(new MemoryPageStore(), { rscDir, manifest, hooksHash: () => HASH })
    const response = await servePage(new Request('http://localhost/loja', { headers: { cookie: 's=ana' } }), withPart, {
      store,
      registry: new PageCacheRegistry(),
      cacheEnabled: true,
      shared: true,
      ttl: 60,
      swr: 60,
      browserMaxAge: 0,
      maxEntryBytes: 1000,
      sessionCookie: 's',
      renderParts: (request, parts) =>
        new Blob([
          `<script>${parts[0]?.name} ${parts[0]?.props} de ${request.headers.get('cookie')}</script>`,
        ]).stream(),
    })
    expect(await response.text()).toBe(
      '<html><body>loja<script>cart {"currency":"BRL"} de s=ana</script></body></html>',
    )
    expect(response.headers.get('cache-control')).toBe('private, no-store')
  })

  it('pede o HTML completo, que se lê sem JavaScript', async () => {
    const asked: (string | null)[] = []
    await build({
      default: (request) => {
        asked.push(request.headers.get(WHOLE_HEADER))
        return handler(request)
      },
    })
    expect(asked).toEqual(['1', '1', '1', '1'])
  })

  it('falha aponta cada página e o motivo, e não deixa nada gravado', async () => {
    const bad = async (request: Request) => {
      if (request.url.includes('/blog/a')) throw new Error('banco indisponível')
      return handler(request)
    }
    await expect(build({ default: bad })).rejects.toThrow(/\/blog\/a: banco indisponível/)
    expect(readPrerenderManifest(rscDir).pages).toEqual([])
  })

  it.each([
    ['500', /status 500/, async () => new Response('', { status: 500 })],
    [
      'erro dentro do stream',
      /quebrou/,
      async () => {
        reportRenderError(new Error('quebrou'))
        return new Response('x')
      },
    ],
    [
      'erro que o React mascarou ao gerar o HTML',
      /motivo real/,
      async () => {
        reportRenderError(new Error('motivo real'))
        throw new Error('An error occurred in the Server Components render')
      },
    ],
    [
      'falha de dado que a página tratou',
      /sem banco/,
      async () => {
        const get = cached(
          async () => {
            throw new Error('sem banco')
          },
          { key: 'pre-falha', tags: ['x'] },
        )
        await get().catch(() => null)
        return new Response('indisponível')
      },
    ],
  ])('também quebra com %s', async (_name, message, page) => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    await expect(build({ default: page })).rejects.toThrow(message)
  })

  it('página que não termina quebra o build em vez de travá-lo', async () => {
    const never = { default: () => new Promise<Response>(() => {}), prerenderPaths: async () => ['/trava'] }
    await expect(build(never, 50)).rejects.toThrow('/trava: não terminou')
  })

  it('página grande demais fica de fora', async () => {
    const { manifest, skipped } = await build({ default: async () => new Response('x'.repeat(1001)) })
    expect(manifest.pages).toEqual([])
    expect(skipped.map(({ path }) => path)).toEqual(['/', '/blog/a'])
  })

  it.each([
    ['404', async () => new Response('', { status: 404 })],
    ['redirect', async () => new Response(null, { status: 307, headers: { Location: '/' } })],
    [
      'notFound() depois do início',
      async () => {
        reportRenderError(notFoundError())
        return new Response('x')
      },
    ],
  ])('%s é resposta válida: fica para a visita, sem quebrar o build', async (_name, page) => {
    const { manifest, skipped } = await build({ default: page })
    expect(manifest.pages).toEqual([])
    expect(skipped).toHaveLength(2)
  })
})

describe('produção', () => {
  it('responde sem render, com o hash real dos hooks', async () => {
    await build()
    const visit = boot()
    db = 'v2'
    const html = await visit('/blog/a')
    expect(html).toBe(`/blog/a v1 ${HASH}`)
    expect(html).not.toContain(HOOKS_HASH_PLACEHOLDER)
    expect(await visit('/blog/a.rsc')).toBe(`/blog/a.rsc v1 ${HASH}`)
    expect(renders).toBe(0)
  })

  it('remonta em segundo plano: mudança feita antes de ligar não fica escondida', async () => {
    await build()
    db = 'v2'
    const visit = boot()
    await visit('/')
    await pageCacheRegistry.idle()
    expect(await visit('/')).toBe(`/ v2 ${HASH}`)
    expect(renders).toBe(1)
  })

  it('página que deixou de existir sai na remontagem; com erro, a do build continua', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    await build()
    const visit = boot()
    status = 503
    await visit('/')
    await pageCacheRegistry.idle()
    expect(await visit('/')).toContain('v1')
    await pageCacheRegistry.idle()
    status = 404
    await visit('/')
    await pageCacheRegistry.idle()
    db = 'v2'
    status = 200
    await pageCacheRegistry.invalidateTag('posts')
    expect(await visit('/')).toContain('v2')
  })

  it.each([
    ['revalidateTag', () => pageCacheRegistry.invalidateTag('posts')],
    ['revalidatePath', () => pageCacheRegistry.invalidatePath('/blog/a')],
  ])('%s vale sobre a página do build, mesmo se o driver perder a marca', async (name, invalidate) => {
    await build()
    const driver = new MemoryPageStore()
    const visit = boot(driver)
    db = 'v2'
    await invalidate()
    await driver.delete('rsc:tag:posts')
    await driver.delete('rsc:path:/blog/a')
    // revalidatePath não descarta dados; aqui o dado do build não existe mais em memória.
    expect(await visit('/blog/a'), name).toContain('v2')
  })

  it('invalidação de outra instância (driver compartilhado) vale para a página do build', async () => {
    await build()
    const driver = new MemoryPageStore()
    const other = new PageCacheRegistry()
    other.configure({ store: () => driver })
    // O relógio do registro pode estar alguns ms adiantado (nunca repete): espera passar do build.
    const builtAt = Math.max(...readPrerenderManifest(rscDir).pages.map((page) => page.createdAt ?? 0))
    await vi.waitUntil(() => Date.now() > builtAt, { interval: 1 })
    db = 'v2'
    await other.invalidateTag('posts')
    expect(await boot(driver)('/')).toContain('v2')
  })

  it('o prazo conta de quando o servidor ligou', async () => {
    await build()
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(Date.now() + 3600_000)
    const visit = boot()
    db = 'v2'
    expect(await visit('/')).toContain('v1')
    vi.setSystemTime(Date.now() + 61_000)
    expect(await visit('/')).toContain('v2')
  })

  it('build novo com o mesmo driver nunca lê página nem dado do anterior', async () => {
    const driver = new MemoryPageStore()
    await build()
    const old = boot(driver)
    db = 'antigo'
    await pageCacheRegistry.invalidateTag('posts')
    expect(await old('/')).toContain('antigo')
    db = 'novo'
    await build()
    const fresh = boot(driver)
    expect(await fresh('/')).toContain('novo')
    expect(await getPosts()).toBe('novo')
  })

  it('processo antigo não lê os arquivos do build que tomou o lugar do seu', async () => {
    await build()
    const old = boot()
    await build({ default: async () => new Response('build 2') })
    db = 'v2'
    pageCacheRegistry.configure({
      store: () =>
        createBuildStore(new MemoryPageStore(), {
          rscDir,
          manifest: { buildId: 'x', pages: [] },
          hooksHash: () => HASH,
        }),
    })
    expect(await old('/')).toContain('v2')
  })
})
