// Cache de página por invalidação: revalidateTag / revalidatePath.
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { MemoryPageStore, PAGE_CACHE_PREFIX, type RscCacheStore } from '@core/plugins/built-in/rsc/cache'
import { producePage, servePage, type ServePageOptions } from '@core/plugins/built-in/rsc/serve'
import { PageCacheRegistry } from '@core/plugins/built-in/rsc/revalidate'

let value: string
let renders: number
let gate: Promise<void> | null
let fail: boolean
let headers: Record<string, string>
let store: RscCacheStore
let registry: PageCacheRegistry

const handler = async () => {
  renders++
  if (fail) throw new Error('banco fora')
  const seen = value // lê o dado no início, como uma página de verdade
  if (gate) await gate
  return new Response(`<p>${seen}</p>`, { headers: { 'Content-Type': 'text/html', ...headers } })
}
const opts = (over: Partial<ServePageOptions> = {}): ServePageOptions => ({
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
const visit = async (path = '/blog', o = opts()) =>
  (await servePage(new Request(`http://localhost${path}`), handler, o)).text()
const connect = (r = registry, s = store) =>
  r.configure({
    store: () => s,
    rebuild: (key) =>
      producePage(
        new Request(`http://localhost${key.slice(`${PAGE_CACHE_PREFIX}html:`.length)}`),
        handler,
        opts({ registry: r, store: s }),
      ),
  })

beforeEach(() => {
  value = 'v1'
  renders = 0
  gate = null
  fail = false
  headers = { 'x-rsc-cache-tags': 'posts' }
  store = new MemoryPageStore()
  registry = new PageCacheRegistry()
  connect()
})

describe('revalidateTag', () => {
  it('remonta sozinha: o próximo visitante recebe a nova sem render', async () => {
    expect(await visit()).toBe('<p>v1</p>')
    value = 'v2'
    await registry.invalidateTag('posts')
    await registry.idle()
    expect(renders).toBe(2)
    expect(await visit()).toBe('<p>v2</p>')
    expect(renders).toBe(2)
  })

  it('depois do await ninguém recebe a versão velha, mesmo antes da remontagem', async () => {
    await visit()
    value = 'v2'
    await registry.invalidateTag('posts')
    expect(await visit()).toBe('<p>v2</p>')
    await registry.idle()
    expect(renders).toBe(2) // a remontagem viu que a visita já tinha montado
  })

  it('muitas mudanças seguidas geram uma remontagem', async () => {
    await visit()
    for (let i = 0; i < 100; i++) {
      value = `p${i}`
      await registry.invalidateTag('posts')
    }
    await registry.idle()
    expect(renders).toBe(2)
    expect(await visit()).toBe('<p>p99</p>')
  })

  it('dado alterado DURANTE o render: monta de novo antes de entregar', async () => {
    let open!: () => void
    gate = new Promise((r) => {
      open = r
    })
    const pending = visit()
    await vi.waitFor(() => expect(renders).toBe(1))
    value = 'v2'
    await registry.invalidateTag('posts')
    open()
    expect(await pending).toBe('<p>v2</p>')
    expect(await visit()).toBe('<p>v2</p>')
  })

  it('não mexe em página de outra tag', async () => {
    await visit()
    await registry.invalidateTag('usuarios')
    await registry.idle()
    await visit()
    expect(renders).toBe(1)
  })

  it('remontagem que falha não ressuscita a cópia velha', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    await visit()
    fail = true
    await registry.invalidateTag('posts')
    await registry.idle()
    expect(log).toHaveBeenCalledOnce()
    fail = false
    value = 'v2'
    expect(await visit()).toBe('<p>v2</p>')
    log.mockRestore()
  })

  it('driver compartilhado: a outra instância também deixa de servir a velha', async () => {
    await visit()
    const other = new PageCacheRegistry() // outro processo, sem conhecer a página
    connect(other)
    await new Promise((r) => setTimeout(r, 5))
    value = 'v2'
    await other.invalidateTag('posts')
    expect(await visit()).toBe('<p>v2</p>')
  })
})

describe('revalidatePath', () => {
  it('descarta só o endereço pedido', async () => {
    headers = {}
    await visit('/blog/ol%C3%A1')
    await visit('/sobre')
    value = 'v2'
    await registry.invalidatePath('/blog/olá/')
    await registry.idle()
    expect(await visit('/blog/ol%C3%A1')).toBe('<p>v2</p>')
    expect(await visit('/sobre')).toBe('<p>v1</p>')
    expect(renders).toBe(3)
  })

  it('não monta página que ninguém guardou', async () => {
    await registry.invalidatePath('/nunca')
    await registry.idle()
    expect(renders).toBe(0)
  })
})

describe('prazo e pedidos simultâneos', () => {
  it('com tags não vence; sem tags segue o TTL', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    try {
      await visit('/blog')
      headers = {}
      await visit('/sobre')
      vi.setSystemTime(Date.now() + 24 * 3600_000)
      await visit('/blog')
      expect(renders).toBe(2)
      await visit('/sobre')
      expect(renders).toBe(3)
    } finally {
      vi.useRealTimers()
    }
  })

  it('20 visitas juntas sem cópia guardada fazem um render', async () => {
    const pages = await Promise.all(Array.from({ length: 20 }, () => visit()))
    expect(new Set(pages)).toEqual(new Set(['<p>v1</p>']))
    expect(renders).toBe(1)
  })

  it('usuário logado nunca usa nem grava o cache, e o header interno não vaza', async () => {
    const req = () => new Request('http://localhost/blog', { headers: { cookie: 'fluxstack_session=1' } })
    const res = await servePage(req(), handler, opts())
    expect(res.headers.get('x-rsc-cache-tags')).toBeNull()
    expect(res.headers.get('cache-control')).toBe('private, no-store')
    await visit()
    expect(renders).toBe(2)
  })

  it('desligado (dev), invalidar não faz nada', async () => {
    registry.configure(null)
    await expect(registry.invalidateTag('posts')).resolves.toBeUndefined()
  })
})
