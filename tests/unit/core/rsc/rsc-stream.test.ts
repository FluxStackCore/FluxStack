// Visita sem cópia: envia aos poucos e guarda ao mesmo tempo.
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { MemoryPageStore, PAGE_CACHE_PREFIX } from '@core/plugins/built-in/rsc/cache'
import { PageCacheRegistry } from '@core/plugins/built-in/rsc/revalidate'
import { currentScope, reportRenderError, runInScope } from '@core/plugins/built-in/rsc/scope'
import { producePage, servePage, type RscHandler, type ServePageOptions } from '@core/plugins/built-in/rsc/serve'
import { NEARBY_HEADER, WHOLE_HEADER } from '@core/utils/rsc-action'
import { CSRF_COOKIE } from '@core/utils/csrf'

const encoder = new TextEncoder()
let store: MemoryPageStore
let registry: PageCacheRegistry
/** Renders abertos, na ordem; cada um manda o começo e espera. */
let renders: { finish: (end?: string) => void; fail: () => void; breakInside: () => void }[]
let value: string

const handler: RscHandler = async () => {
  const scope = currentScope()!
  let controller!: ReadableStreamDefaultController<Uint8Array>
  const body = new ReadableStream<Uint8Array>({
    start(c) {
      controller = c
    },
  })
  controller.enqueue(encoder.encode(`<p>${value}</p>`))
  renders.push({
    finish: (end = '<p>fim</p>') => {
      controller.enqueue(encoder.encode(end))
      controller.close()
    },
    fail: () => controller.error(new Error('caiu')),
    breakInside: () => runInScope(scope, () => reportRenderError(new Error('quebrou'))),
  })
  return new Response(body, { headers: { 'Content-Type': 'text/html', 'x-rsc-cache-tags': 'posts' } })
}
const options = (over: Partial<ServePageOptions> = {}): ServePageOptions => ({
  store,
  registry,
  cacheEnabled: true,
  ttl: 60,
  swr: 60,
  browserMaxAge: 0,
  maxEntryBytes: 1_000_000,
  sessionCookie: 'fluxstack_session',
  ...over,
})
const visit = (over?: Partial<ServePageOptions>) =>
  servePage(new Request('http://localhost/blog', { headers: { cookie: `${CSRF_COOKIE}=a` } }), handler, options(over))
const read = async (reader: ReadableStreamDefaultReader<Uint8Array>) =>
  new TextDecoder().decode((await reader.read()).value)
const stored = () => store.get(`${PAGE_CACHE_PREFIX}html:/blog`)
const settled = () => new Promise((resolve) => setTimeout(resolve, 5))

beforeEach(() => {
  store = new MemoryPageStore()
  registry = new PageCacheRegistry()
  registry.configure({ store: () => store, rebuild: async () => {} })
  renders = []
  value = 'v1'
})

describe('envio aos poucos', () => {
  it('o começo sai antes do fim; quem chega no meio usa o mesmo render', async () => {
    const first = (await visit()).body!.getReader()
    expect(await read(first)).toBe('<p>v1</p>')
    const second = (await visit()).body!.getReader()
    expect(await read(second)).toBe('<p>v1</p>')
    expect(await stored()).toBeNull()

    renders[0].finish()
    expect([await read(first), await read(second)]).toEqual(['<p>fim</p>', '<p>fim</p>'])
    await settled()
    const hit = await visit()
    expect(await hit.text()).toBe('<p>v1</p><p>fim</p>')
    expect(hit.headers.get('cache-control')).toMatch(/^public/)
    expect(renders).toHaveLength(1)
  })

  it('resposta em andamento não pode ficar no CDN e não vaza headers internos', async () => {
    const { headers } = await visit()
    expect(headers.get('cache-control')).toBe('private, no-store')
    expect(headers.get('etag')).toBeNull()
    expect(headers.get('vary')).toMatch(/Cookie/)
    expect(headers.get('x-rsc-cache-tags')).toBeNull()
  })

  it('página que termina logo sai inteira, com ETag', async () => {
    const pending = visit()
    await vi.waitFor(() => expect(renders).toHaveLength(1), { interval: 1 })
    renders[0].finish()
    const response = await pending
    expect(response.headers.get('etag')).toBeTruthy()
    expect(response.headers.get('cache-control')).toMatch(/^public/)
  })
})

describe('HTML com partes que só o JavaScript mostra', () => {
  it('serve a quem chega e é trocada por uma cópia com tudo no lugar', async () => {
    const wholes: boolean[] = []
    const asking: RscHandler = (request) => {
      wholes.push(request.headers.has(WHOLE_HEADER))
      return handler(request)
    }
    const url = new Request('http://localhost/blog')
    registry.configure({
      store: () => store,
      rebuild: () => producePage(url, asking, options({ whole: true })),
    })
    const first = await servePage(url, asking, options())
    renders[0].finish('<template id="B:0"></template><div hidden id="S:0">tarde</div>')
    await first.text()

    await vi.waitFor(() => expect(renders).toHaveLength(2))
    expect(await stored()).toMatchObject({ provisional: true })
    renders[1].finish('<p>no lugar</p>')
    await registry.idle()
    expect(await stored()).toMatchObject({ html: '<p>v1</p><p>no lugar</p>', provisional: false })
    expect(wholes).toEqual([false, true])
  })
})

describe('link que só apareceu na tela', () => {
  const ask = (cookie = '') =>
    servePage(
      new Request('http://localhost/blog.rsc', { headers: { [NEARBY_HEADER]: '1', cookie } }),
      handler,
      options(),
    )

  it('recebe a página guardada; sem cópia, ou com sessão, 204 sem montar nada', async () => {
    expect((await ask()).status).toBe(204)
    expect(renders).toHaveLength(0)

    const visit = servePage(new Request('http://localhost/blog.rsc'), handler, options())
    await vi.waitFor(() => expect(renders).toHaveLength(1), { interval: 1 })
    renders[0].finish()
    await (await visit).text()
    await settled()
    const copy = await ask()
    expect([copy.status, await copy.text()]).toEqual([200, '<p>v1</p><p>fim</p>'])

    const loggedIn = await ask('fluxstack_session=x')
    expect([loggedIn.status, loggedIn.headers.get('cache-control')]).toEqual([204, 'private, no-store'])
    expect(renders).toHaveLength(1)
  })
})

describe('falhas', () => {
  it('visitante que desconecta não interrompe os outros nem o que será guardado', async () => {
    const gone = await visit()
    const other = await visit()
    await gone.body!.cancel()
    renders[0].finish()
    expect(await other.text()).toBe('<p>v1</p><p>fim</p>')
    await settled()
    expect(await stored()).not.toBeNull()
  })

  it('stream que cai no meio: nada truncado é guardado e o próximo recebe um render novo', async () => {
    const broken = await visit()
    renders[0].fail()
    await expect(broken.text()).rejects.toThrow('caiu')
    await settled()
    expect(await stored()).toBeNull()

    const next = visit()
    await vi.waitFor(() => expect(renders).toHaveLength(2))
    renders[1].finish()
    expect(await (await next).text()).toBe('<p>v1</p><p>fim</p>')
  })

  it('erro dentro da página (tela de erro no HTML): entrega, mas não guarda', async () => {
    const response = await visit()
    renders[0].breakInside()
    renders[0].finish('<p>deu erro</p>')
    expect(await response.text()).toBe('<p>v1</p><p>deu erro</p>')
    await settled()
    expect(await stored()).toBeNull()
  })

  it('quem já recebia a página com erro não dispara outro render', async () => {
    const pages = [await visit(), await visit(), await visit()]
    renders[0].breakInside()
    renders[0].finish()
    await Promise.all(pages.map((page) => page.text()))
    await settled()
    expect(renders).toHaveLength(1)
  })

  it('erro rápido também não sai como público', async () => {
    const pending = visit()
    await vi.waitFor(() => expect(renders).toHaveLength(1), { interval: 1 })
    renders[0].breakInside()
    renders[0].finish()
    expect((await pending).headers.get('cache-control')).toBe('private, no-store')
    expect(await stored()).toBeNull()
  })

  it('página grande demais é entregue sem guardar', async () => {
    const response = await visit({ maxEntryBytes: 10 })
    renders[0].finish()
    expect(await response.text()).toBe('<p>v1</p><p>fim</p>')
    await settled()
    expect(await stored()).toBeNull()
  })
})

describe('invalidação durante o envio', () => {
  it('quem chega depois do await não recebe o render velho; a cópia guardada é a nova', async () => {
    const old = await visit()
    value = 'v2'
    await registry.invalidateTag('posts')
    const late = visit()
    renders[0].finish()
    expect(await old.text()).toBe('<p>v1</p><p>fim</p>')
    await vi.waitFor(() => expect(renders).toHaveLength(2))
    renders[1].finish()
    expect(await (await late).text()).toBe('<p>v2</p><p>fim</p>')
    await settled()
    expect(await (await visit()).text()).toBe('<p>v2</p><p>fim</p>')
    expect(renders).toHaveLength(2)
  })
})
