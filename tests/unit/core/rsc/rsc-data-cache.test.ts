// Cache de dado (`cached`), ligado às tags das páginas.
import { describe, it, expect, vi, beforeEach, afterEach, expectTypeOf } from 'vitest'
import { FileCacheDriver, MemoryCacheDriver, cached, revalidatePath, revalidateTag } from '@server/cache'
import { MemoryPageStore, type RscCacheStore } from '@core/plugins/built-in/rsc/cache'
import { producePage, servePage, type ServePageOptions } from '@core/plugins/built-in/rsc/serve'
import { PageCacheRegistry, pageCacheRegistry as registry } from '@core/plugins/built-in/rsc/revalidate'
import { newScope, reportRenderError, runInScope } from '@core/plugins/built-in/rsc/scope'
import { deserialize, serialize, stableKey } from '@core/plugins/built-in/rsc/serialize'
import { mkdtempSync, rmSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'

let db: string
let queries: number
let store: RscCacheStore

const query = async () => {
  queries++
  const seen = db
  await Promise.resolve()
  return seen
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
/** Visita uma página cujo corpo é o resultado de `body`. */
const visit = async (body: () => Promise<string>, headers: Record<string, string> = {}, path = '/blog') => {
  const handler = async () => new Response(await body(), { headers: { 'Content-Type': 'text/html', ...headers } })
  return servePage(new Request(`http://localhost${path}`, { headers: { cookie: 'XSRF-TOKEN=x' } }), handler, opts())
}

beforeEach(() => {
  db = 'v1'
  queries = 0
  store = new MemoryPageStore()
  registry.configure({ store: () => store })
})
afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
  registry.configure(null)
})

describe('cached', () => {
  it('guarda por argumentos e preserva os tipos', async () => {
    const getPost = cached(async (slug: string, page: number = 1) => ({ slug, page, at: new Date(0), n: ++queries }), {
      key: 'post',
      tags: ['posts'],
    })
    expectTypeOf(getPost).parameters.toEqualTypeOf<[slug: string, page?: number | undefined]>()
    expectTypeOf(getPost).returns.resolves.toEqualTypeOf<{ slug: string; page: number; at: Date; n: number }>()

    expect(await getPost('a')).toEqual({ slug: 'a', page: 1, at: new Date(0), n: 1 })
    expect((await getPost('a')).n).toBe(1)
    expect((await getPost('b')).n).toBe(2)
    expect((await getPost('a', 2)).n).toBe(3)
  })

  it('a ordem das propriedades do argumento não muda a chave', async () => {
    const list = cached(async (_f: { a?: number; b?: number }) => ++queries, { key: 'list', tags: ['x'] })
    expect(await list({ a: 1, b: 2 })).toBe(1)
    expect(await list({ b: 2, a: 1 })).toBe(1)
    expect(await list({ a: 2, b: 1 })).toBe(2)
  })

  it('argumento ou resultado que não dá para guardar é recusado, citando a chave', async () => {
    const f = cached(async (_x: unknown) => 1, { key: 'recusa', tags: ['x'] })
    await expect(f(new Request('http://localhost'))).rejects.toThrow(/recusa.*Request/)
    await expect(f(() => 1)).rejects.toThrow(/recusa.*function/)
    class Money {
      cents = 1
    }
    await expect(cached(async () => new Money(), { key: 'classe', tags: ['x'] })()).rejects.toThrow(/classe.*Money/)
  })

  it('20 chamadas juntas fazem um cálculo, e cada uma recebe a própria cópia', async () => {
    const get = cached(
      async () => {
        queries++
        return { list: [1] }
      },
      { key: 'juntas', tags: ['x'] },
    )
    const results = await Promise.all(Array.from({ length: 20 }, () => get()))
    expect(queries).toBe(1)
    results[0]?.list.push(2)
    expect(results[1]).toEqual({ list: [1] })
    expect(await get()).toEqual({ list: [1] })
  })

  it('erro não é guardado', async () => {
    let fail = true
    const get = cached(
      async () => {
        queries++
        if (fail) throw new Error('banco fora')
        return 'ok'
      },
      { key: 'erro', tags: ['x'] },
    )
    await expect(get()).rejects.toThrow('banco fora')
    fail = false
    expect(await get()).toBe('ok')
    expect(queries).toBe(2)
  })

  it('null e undefined também ficam guardados', async () => {
    const get = cached(
      async (v: null | undefined) => {
        queries++
        return v
      },
      { key: 'vazio', tags: ['x'] },
    )
    expect(await get(null)).toBeNull()
    expect(await get(null)).toBeNull()
    expect(await get(undefined)).toBeUndefined()
    expect(await get(undefined)).toBeUndefined()
    expect(queries).toBe(2)
  })

  it('prazo: revalidate vence; com tags não vence; sem nada, 60 s', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    const count = () => ++queries
    const short = cached(count, { key: 'curto', revalidate: 10 })
    const tagged = cached(count, { key: 'tags', tags: ['x'] })
    const plain = cached(count, { key: 'padrao' })
    expect([await short(), await tagged(), await plain()]).toEqual([1, 2, 3])
    vi.setSystemTime(Date.now() + 11_000)
    expect([await short(), await tagged(), await plain()]).toEqual([4, 2, 3])
    vi.setSystemTime(Date.now() + 60_000)
    expect(await plain()).toBe(5)
    vi.setSystemTime(Date.now() + 86_400_000)
    expect(await tagged()).toBe(2)
  })

  it('driver fora do ar: calcula sem cache', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    store = {
      get: async () => {
        throw new Error('redis')
      },
      set: async () => {},
      delete: async () => false,
    }
    expect(await cached(query, { key: 'fora', tags: ['x'] })()).toBe('v1')
    expect(log).toHaveBeenCalled()
  })

  it('avisa quando é criado durante um render', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    runInScope(newScope(), () => cached(query, { key: 'dentro', tags: ['x'] }))
    expect(warn).toHaveBeenCalledWith(expect.stringContaining("cached('dentro')"))
  })

  it('em dev, a função recriada (HMR) não usa o dado do código antigo', async () => {
    registry.configure({ store: () => store, dev: true })
    const make = () => cached(query, { key: 'hmr', tags: ['x'] })
    const first = make()
    await first()
    await first()
    expect(queries).toBe(1)
    await make()()
    expect(queries).toBe(2)
  })
})

describe('revalidateTag com dados', () => {
  it('descarta o dado, inclusive por tag calculada dos argumentos', async () => {
    const get = cached(async (_id: string) => query(), { key: 'p', tags: (id) => [`p:${id}`] })
    await get('1')
    await get('2')
    db = 'v2'
    await revalidateTag('p:1')
    expect(await get('1')).toBe('v2')
    expect(await get('2')).toBe('v1')
  })

  it('dado invalidado DURANTE o cálculo é refeito, nunca guardado velho', async () => {
    let open!: () => void
    const gate = new Promise<void>((r) => {
      open = r
    })
    const get = cached(
      async () => {
        queries++
        const seen = db
        await gate
        return seen
      },
      { key: 'corrida', tags: ['posts'] },
    )
    const pending = get()
    await vi.waitFor(() => expect(queries).toBe(1))
    db = 'v2'
    await revalidateTag('posts')
    open()
    expect(await pending).toBe('v2')
    expect(await get()).toBe('v2')
    expect(queries).toBe(2)
  })

  it('a página que usou o dado sai junto, sem declarar a tag', async () => {
    const get = cached(query, { key: 'pag', tags: ['posts'] })
    expect(await (await visit(get)).text()).toBe('v1')
    db = 'v2'
    expect(await (await visit(get)).text()).toBe('v1')
    await revalidateTag('posts')
    expect(await (await visit(get)).text()).toBe('v2')
    expect(queries).toBe(2)
  })

  it('a tag chega à página mesmo com o dado já guardado e aninhado em outro', async () => {
    const inner = cached(query, { key: 'inner', tags: ['posts'] })
    const outer = cached(async () => `[${await inner()}]`, { key: 'outer', tags: ['home'] })
    await outer()
    expect(await (await visit(outer)).text()).toBe('[v1]')
    db = 'v2'
    await revalidateTag('posts')
    expect(await (await visit(outer)).text()).toBe('[v2]')
  })

  it('páginas montadas ao mesmo tempo não trocam tags', async () => {
    const a = cached(
      async () => {
        await new Promise((r) => setTimeout(r, 5))
        return db
      },
      { key: 'sa', tags: ['a'] },
    )
    const b = cached(
      async () => {
        await new Promise((r) => setTimeout(r, 5))
        return db
      },
      { key: 'sb', tags: ['b'] },
    )
    await Promise.all([visit(a, {}, '/a'), visit(b, {}, '/b')])
    db = 'v2'
    await revalidateTag('a')
    expect(await (await visit(a, {}, '/a')).text()).toBe('v2')
    expect(await (await visit(b, {}, '/b')).text()).toBe('v1')
  })

  it.each([
    ['memória', () => new MemoryCacheDriver()],
    ['disco', () => new FileCacheDriver({ dir: mkdtempSync(join(tmpdir(), 'flux-cache-')) })],
  ])('duas instâncias com driver compartilhado (%s)', async (_name, make) => {
    const driver = make()
    store = driver
    const get = cached(query, { key: 'multi', tags: ['posts'] })
    expect(await (await visit(get)).text()).toBe('v1')
    const other = new PageCacheRegistry()
    other.configure({ store: () => driver })
    await new Promise((r) => setTimeout(r, 5))
    db = 'v2'
    await other.invalidateTag('posts')
    expect(await get()).toBe('v2')
    expect(await (await visit(get)).text()).toBe('v2')
    if (driver instanceof FileCacheDriver) rmSync((driver as unknown as { dir: string }).dir, { recursive: true })
  })

  it('revalidatePath em outra instância também vale', async () => {
    await visit(query)
    const other = new PageCacheRegistry()
    other.configure({ store: () => store })
    await store.set('rsc:path:/blog', Date.now() + 5) // outra instância invalidou durante o render
    db = 'v2'
    expect(await (await visit(query)).text()).toBe('v2')
    await revalidatePath('/blog')
  })
})

describe('página que usa dados', () => {
  it('o prazo do dado limita o da página e o do CDN', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    const get = cached(query, { key: 'prazo', revalidate: 10 })
    const res = await visit(get, { 'x-rsc-cache-tags': 'home' }) // com tags, a página não venceria
    expect(res.headers.get('cache-control')).toContain('s-maxage=10,')
    db = 'v2'
    vi.setSystemTime(Date.now() + 11_000)
    expect(await (await visit(get, { 'x-rsc-cache-tags': 'home' })).text()).toBe('v2')
  })

  it('a página só vale o tempo que ainda resta ao dado', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    const get = cached(query, { key: 'idade', revalidate: 10 })
    await get()
    vi.setSystemTime(Date.now() + 7000)
    const res = await visit(get, { 'x-rsc-cache-tags': 'home' })
    expect(res.headers.get('cache-control')).toContain('s-maxage=3,')
  })

  it('dado alterado enquanto a página é gravada: quem pediu já recebe a versão nova', async () => {
    const get = cached(query, { key: 'gravando', tags: ['posts'] })
    const save = store.set.bind(store)
    vi.spyOn(store, 'set').mockImplementation(async (key, value, ttl) => {
      await save(key, value, ttl)
      if (db === 'v1' && key.startsWith('rsc:page:')) {
        db = 'v2'
        await revalidateTag('posts')
      }
    })
    expect(await (await visit(get)).text()).toBe('v2')
    expect(await (await visit(get)).text()).toBe('v2')
  })

  it('se o dado não pôde ser guardado, a página também não é', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const get = cached(query, { key: 'sem-lugar', tags: ['posts'] })
    const save = store.set.bind(store)
    vi.spyOn(store, 'set').mockImplementation(async (key, value, ttl) => {
      if (key.startsWith('rsc:data:')) throw new Error('disco cheio')
      await save(key, value, ttl)
    })
    expect(await (await visit(get)).text()).toBe('v1')
    db = 'v2'
    expect(await (await visit(get)).text()).toBe('v2')
  })

  it('página que tratou a falha do dado, ou com erro no stream, não é guardada', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    let fail = true
    const get = cached(
      async () => {
        if (fail) throw new Error('fora')
        return 'ok'
      },
      { key: 'tratada', tags: ['x'] },
    )
    const page = () => get().catch(() => 'indisponível')
    expect(await (await visit(page)).text()).toBe('indisponível')
    fail = false
    expect(await (await visit(page)).text()).toBe('ok')

    let broken = true
    const stream = async () => {
      if (broken) reportRenderError(new Error('x'))
      return broken ? 'erro' : 'ok'
    }
    expect(await (await visit(stream, {}, '/s')).text()).toBe('erro')
    broken = false
    expect(await (await visit(stream, {}, '/s')).text()).toBe('ok')
  })
})

describe('serialize', () => {
  it('ida e volta sem perder tipos', () => {
    const value = {
      d: new Date(5),
      bad: new Date(NaN),
      m: new Map([[{ a: 1 }, new Set([1n])]]),
      u: undefined,
      nan: NaN,
      inf: -Infinity,
      list: [undefined, null, 'é'],
      $: 'cifrão',
      nested: { $: 'date', v: 1 },
    }
    expect(deserialize(serialize(value))).toEqual(value)
  })
  it('`__proto__` vira dado comum e ciclo é recusado', () => {
    const back = deserialize(serialize(JSON.parse('{"__proto__":{"admin":true}}'))) as { admin?: boolean }
    expect(back.admin).toBeUndefined()
    const loop: { self?: unknown } = {}
    loop.self = loop
    expect(() => serialize(loop)).toThrow(/circular/)
  })
  it('valores diferentes nunca dão a mesma chave', () => {
    const values = [
      1,
      '1',
      null,
      undefined,
      NaN,
      'NaN',
      [],
      [undefined],
      {},
      { a: undefined },
      1n,
      new Date(1),
      { $: 'bigint', v: '1' },
    ]
    expect(new Set(values.map((v) => stableKey([v]))).size).toBe(values.length)
  })
})

describe('página vencida que usa cached()', () => {
  it('a remontagem refaz o dado de mesmo prazo: não sai página nova com dado velho', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    const getPrice = cached(query, { key: 'preco', revalidate: 60 })
    const handler = async () =>
      new Response(await getPrice(), { headers: { 'Content-Type': 'text/html', 'x-rsc-cache': 'ttl:60' } })
    const request = () => new Request('http://localhost/preco', { headers: { cookie: 'XSRF-TOKEN=x' } })
    registry.configure({ store: () => store, rebuild: () => producePage(request(), handler, opts()) })
    const get = async () => (await servePage(request(), handler, opts())).text()

    expect(await get()).toBe('v1')
    db = 'v2'
    vi.setSystemTime(Date.now() + 61_000)
    expect(await get()).toBe('v1') // a cópia, na hora
    expect(queries).toBe(1)
    await registry.idle()
    expect(queries).toBe(2)
    expect(await get()).toBe('v2')
  })

  // `liveState` promete o valor de no máximo 1 s atrás: a sobra de RSC_CACHE_SWR não pode passar disso.
  it('dado de prazo curto: a cópia vencida não sai por mais tempo do que o dado valeu', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    const getVotes = cached(query, { key: 'votos', revalidate: 1 })
    const handler = async () => new Response(await getVotes(), { headers: { 'Content-Type': 'text/html' } })
    const request = () => new Request('http://localhost/votos', { headers: { cookie: 'XSRF-TOKEN=x' } })
    registry.configure({ store: () => store, rebuild: () => producePage(request(), handler, opts()) })
    const get = async () => (await servePage(request(), handler, opts())).text()

    expect(await get()).toBe('v1')
    db = 'v2'
    vi.setSystemTime(Date.now() + 30_000)
    expect(await get()).toBe('v2')
  })
})
