// Página em envio que lê `cached()`: herda tags e prazo do dado, é guardada e sai com revalidateTag.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MemoryPageStore, PAGE_CACHE_PREFIX, type CachedPage } from '@core/plugins/built-in/rsc/cache'
import { pageCacheRegistry, revalidateTag } from '@core/plugins/built-in/rsc/revalidate'
import { reportRenderError } from '@core/plugins/built-in/rsc/scope'
import { servePage, type RscHandler } from '@core/plugins/built-in/rsc/serve'
import { CSRF_COOKIE } from '@core/utils/csrf'
import { notFoundError } from '@core/utils/control-flow'
import { cached } from '@server/cache'

let store: MemoryPageStore
let db: string
let renders: number
let slow: PromiseWithResolvers<void>
let late: () => void
const getPosts = cached(async () => db, { key: 'stream-posts', tags: ['posts'], revalidate: 30 })

/** Manda o começo na hora; o dado só é lido depois, com o envio já aberto. */
const handler: RscHandler = async () => {
  renders++
  const encoder = new TextEncoder()
  return new Response(
    new ReadableStream<Uint8Array>({
      async start(controller) {
        controller.enqueue(encoder.encode('<p>carregando</p>'))
        await slow.promise
        late()
        controller.enqueue(encoder.encode(`<p>${await getPosts()}</p>`))
        controller.close()
      },
    }),
    { headers: { 'Content-Type': 'text/html' } },
  )
}
const visit = () =>
  servePage(new Request('http://localhost/blog', { headers: { cookie: `${CSRF_COOKIE}=a` } }), handler, {
    store,
    registry: pageCacheRegistry,
    cacheEnabled: true,
    ttl: 60,
    swr: 60,
    browserMaxAge: 0,
    maxEntryBytes: 1e6,
    sessionCookie: 's',
  })
const stored = () => store.get<CachedPage>(`${PAGE_CACHE_PREFIX}html:/blog`)
const v1 = '<p>carregando</p><p>v1</p>'

beforeEach(() => {
  store = new MemoryPageStore()
  pageCacheRegistry.configure({ store: () => store })
  db = 'v1'
  renders = 0
  late = () => {}
  slow = Promise.withResolvers()
})
afterEach(() => pageCacheRegistry.configure(null))

describe('envio + dados guardados', () => {
  it('guarda com as tags e o prazo do dado lido no meio do envio; revalidateTag descarta', async () => {
    const first = await visit()
    expect(first.headers.get('cache-control')).toBe('private, no-store') // em envio
    slow.resolve()
    expect(await first.text()).toBe(v1)
    await vi.waitFor(async () => expect(await stored()).toMatchObject({ html: v1, tags: ['posts'] }))

    const hit = await visit()
    expect(await hit.text()).toBe(v1)
    expect(hit.headers.get('cache-control')).toMatch(/s-maxage=(29|30),/)
    expect(renders).toBe(1)

    db = 'v2'
    await revalidateTag('posts')
    expect(await stored()).toBeNull()
    expect(await (await visit()).text()).toBe('<p>carregando</p><p>v2</p>')
  })

  it('tag do dado invalidada com o envio aberto: quem chega depois espera a versão nova', async () => {
    // O dado já foi lido, mas o envio ainda não terminou.
    const end = Promise.withResolvers<void>()
    const page: RscHandler = async () => {
      renders++
      const text = await getPosts()
      return new Response(
        new ReadableStream<Uint8Array>({
          async start(controller) {
            controller.enqueue(new TextEncoder().encode(text))
            await end.promise
            controller.close()
          },
        }),
      )
    }
    const open = () =>
      servePage(new Request('http://localhost/blog'), page, {
        store,
        registry: pageCacheRegistry,
        cacheEnabled: true,
        ttl: 60,
        swr: 60,
        browserMaxAge: 0,
        maxEntryBytes: 1e6,
        sessionCookie: 's',
      })
    const old = await open()
    db = 'v2'
    await revalidateTag('posts')
    const next = open()
    end.resolve()
    expect([await old.text(), await (await next).text()]).toEqual(['v1', 'v2'])
  })

  it.each([
    ['erro', new Error('quebrou')],
    ['notFound()', notFoundError()],
  ])('%s depois do início do envio: entrega e não guarda', async (_name, error) => {
    late = () => reportRenderError(error)
    const response = await visit()
    slow.resolve()
    expect(await response.text()).toBe(v1)
    await new Promise((resolve) => setTimeout(resolve, 5))
    expect(await stored()).toBeNull()
  })
})
