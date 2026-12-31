// Cache de página por invalidação: revalidateTag / revalidatePath.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { MemoryPageStore, PAGE_CACHE_PREFIX, type RscCacheStore } from '@core/plugins/built-in/rsc/cache'
import { producePage, servePage, type ServePageOptions } from '@core/plugins/built-in/rsc/serve'
import { PageCacheRegistry } from '@core/plugins/built-in/rsc/revalidate'
import { actionRequest, openAction } from '@core/plugins/built-in/rsc/action-context'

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

describe('cópia vencida (RSC_CACHE_SWR)', () => {
  const MINUTE = 60_000
  /** Quem já tem o cookie CSRF: é quem recebe `public`. */
  const get = (o = opts()) =>
    servePage(new Request('http://localhost/blog', { headers: { cookie: 'XSRF-TOKEN=x' } }), handler, o)
  const later = (ms: number) => vi.setSystemTime(Date.now() + ms)

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] })
    headers = { 'x-rsc-cache': 'ttl:60' }
  })
  afterEach(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
  })

  it('vencido o prazo, responde na hora com a cópia e a visita seguinte já traz a nova', async () => {
    const fresh = await get()
    expect(fresh.headers.get('cache-control')).toBe('public, s-maxage=60, stale-while-revalidate=60')
    value = 'v2'
    later(MINUTE + 1000)

    const stale = await get()
    expect(await stale.text()).toBe('<p>v1</p>')
    expect(renders).toBe(1) // ninguém esperou
    // O CDN não pode somar o prazo dele ao nosso.
    expect(stale.headers.get('cache-control')).toBe('public, s-maxage=1, stale-while-revalidate=0')
    // Nem o navegador, com RSC_CACHE_BROWSER_MAX_AGE.
    const kept = await get(opts({ browserMaxAge: 30 }))
    expect(kept.headers.get('cache-control')).toBe('public, s-maxage=1, stale-while-revalidate=0')

    await registry.idle()
    expect(renders).toBe(2)
    const next = await get()
    expect(await next.text()).toBe('<p>v2</p>')
    expect(next.headers.get('cache-control')).toBe('public, s-maxage=60, stale-while-revalidate=60')
    expect(renders).toBe(2)
    const browser = await get(opts({ browserMaxAge: 30 }))
    expect(browser.headers.get('cache-control')).toBe('public, s-maxage=60, stale-while-revalidate=60, max-age=30')
  })

  it('dez pedidos juntos na página vencida fazem um render', async () => {
    await get()
    value = 'v2'
    later(MINUTE + 1000)
    const pages = await Promise.all(Array.from({ length: 10 }, async () => (await get()).text()))
    expect(new Set(pages)).toEqual(new Set(['<p>v1</p>']))
    await registry.idle()
    expect(renders).toBe(2)
    expect(await (await get()).text()).toBe('<p>v2</p>')
    await registry.idle()
    expect(renders).toBe(2)
  })

  it('erro ao remontar mantém a cópia e vai para o log', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    await get()
    value = 'v2'
    later(MINUTE + 1000)
    fail = true
    expect(await (await get()).text()).toBe('<p>v1</p>')
    await registry.idle()
    expect(log).toHaveBeenCalledOnce()
    expect(String(log.mock.calls[0]?.[0])).toContain('banco fora')

    expect(await (await get()).text()).toBe('<p>v1</p>') // a cópia continua
    fail = false
    await registry.idle()
    expect(await (await get()).text()).toBe('<p>v2</p>')
  })

  it('depois de prazo + swr a cópia não sai mais', async () => {
    await get()
    value = 'v2'
    later(2 * MINUTE + 1000)
    expect(await (await get()).text()).toBe('<p>v2</p>')
  })

  it('revalidateTag continua descartando na hora, vencida ou não', async () => {
    headers = { 'x-rsc-cache': 'ttl:60', 'x-rsc-cache-tags': 'posts' }
    await get()
    value = 'v2'
    await registry.invalidateTag('posts')
    expect(await (await get()).text()).toBe('<p>v2</p>')

    later(MINUTE + 1000)
    value = 'v3'
    await registry.invalidatePath('/blog')
    expect(await (await get()).text()).toBe('<p>v3</p>')
  })

  it('com RSC_CACHE_SWR=0, ou sem quem remonte, a vencida não sai: alguém espera o render', async () => {
    await get(opts({ swr: 0 }))
    value = 'v2'
    later(MINUTE + 1000)
    expect(await (await get(opts({ swr: 0 }))).text()).toBe('<p>v2</p>')

    registry.configure({ store: () => store }) // sem `rebuild`
    value = 'v3'
    later(MINUTE + 1000)
    expect(await (await get()).text()).toBe('<p>v3</p>')
  })

  it('página só com tags não vence nem ganha prazo', async () => {
    headers = { 'x-rsc-cache-tags': 'posts' }
    await get()
    value = 'v2'
    later(24 * 60 * MINUTE)
    const page = await get()
    expect(await page.text()).toBe('<p>v1</p>')
    expect(page.headers.get('cache-control')).toBe('public, s-maxage=60, stale-while-revalidate=60')
    await registry.idle()
    expect(renders).toBe(1)
  })
})

describe('onRevalidate: o servidor ouve a invalidação', () => {
  afterEach(() => vi.restoreAllMocks())

  it('100 invalidações seguidas chamam o ouvinte uma vez, e só o da tag', async () => {
    const posts = vi.fn()
    const users = vi.fn()
    registry.listen(['posts', 'comentarios'], posts)
    registry.listen(['usuarios'], users)
    for (let i = 0; i < 100; i++) await registry.invalidateTag(i % 2 ? 'posts' : 'comentarios')
    expect(posts).not.toHaveBeenCalled() // só depois da janela
    await registry.idle()
    expect(posts).toHaveBeenCalledOnce()
    expect(users).not.toHaveBeenCalled()
  })

  it('quando roda, a cópia velha já saiu: o ouvinte lê o dado novo', async () => {
    await visit()
    let seen = ''
    registry.listen(['posts'], async () => {
      seen = await visit()
    })
    value = 'v2'
    await registry.invalidateTag('posts')
    await registry.idle()
    expect(seen).toBe('<p>v2</p>')
  })

  it('não roda duas vezes ao mesmo tempo: a invalidação que chega no meio espera e roda depois', async () => {
    let running = 0
    let overlaps = 0
    let open!: () => void
    const calls: number[] = []
    registry.listen(['posts'], async () => {
      if (++running > 1) overlaps++
      calls.push(calls.length)
      if (calls.length === 1) {
        await new Promise<void>((resolve) => {
          open = resolve
        })
      }
      running--
    })
    await registry.invalidateTag('posts')
    await vi.waitFor(() => expect(calls).toHaveLength(1))
    for (let i = 0; i < 20; i++) await registry.invalidateTag('posts')
    await new Promise((resolve) => setTimeout(resolve, 120)) // mais que a janela
    expect(calls).toHaveLength(1)
    open()
    await registry.idle()
    expect(calls).toHaveLength(2)
    expect(overlaps).toBe(0)
  })

  it('a função devolvida para de ouvir, mesmo com uma chamada já marcada', async () => {
    const listener = vi.fn()
    const stop = registry.listen(['posts'], listener)
    await registry.invalidateTag('posts')
    stop()
    await registry.idle()
    await registry.invalidateTag('posts')
    await registry.idle()
    expect(listener).not.toHaveBeenCalled()
  })

  it('ouvinte que falha vai para o log e não atrapalha os outros nem a próxima vez', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    const broken = vi.fn(async () => {
      throw new Error('banco fora')
    })
    const fine = vi.fn()
    registry.listen(['posts'], broken)
    registry.listen(['posts'], fine)
    await registry.invalidateTag('posts')
    await registry.idle()
    await registry.invalidateTag('posts')
    await registry.idle()
    expect(broken).toHaveBeenCalledTimes(2)
    expect(fine).toHaveBeenCalledTimes(2)
    expect(String(log.mock.calls[0]?.[0])).toContain('banco fora')
  })

  it('não enxerga o pedido de quem invalidou', async () => {
    let saw: string | undefined
    registry.listen(['posts'], () => {
      try {
        saw = actionRequest().cookies.get('nome')
      } catch {
        saw = 'ninguém'
      }
    })
    const action = openAction(new Request('http://localhost/blog', { headers: { cookie: 'nome=ana' } }), '1.2.3.4')
    await action.run(async () => {
      expect(actionRequest().cookies.get('nome')).toBe('ana')
      await registry.invalidateTag('posts')
    })
    await registry.idle()
    expect(saw).toBe('ninguém')
  })

  it('revalidatePath não chama ouvinte de tag', async () => {
    const listener = vi.fn()
    registry.listen(['posts'], listener)
    await visit()
    await registry.invalidatePath('/blog')
    await registry.idle()
    expect(listener).not.toHaveBeenCalled()
  })
})
