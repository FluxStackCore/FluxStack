// Itens 3 e 4 da auditoria: cache de página RSC.
//  (a) nunca cachear/servir como public requests com Authorization ou cookie de sessão
//  (b) Set-Cookie nunca junto de Cache-Control: public; Vary: Cookie, Authorization
//  (c) respostas não-200 (ex.: 404) não são cacheadas e preservam o status
// E o contrato (CacheDriver/helpers/CSRF) mora no core, sem importar @server/@client.
import { describe, it, expect, vi, afterEach } from 'vitest'
import { readFileSync } from 'fs'
import { producePage, servePage, type ServePageOptions } from '@core/plugins/built-in/rsc/serve'
import { PageCacheRegistry } from '@core/plugins/built-in/rsc/revalidate'
import { keepCookiePrivate } from '@core/server/http/cookie-cache'
import { MemoryPageStore, isRequestCacheable } from '@core/plugins/built-in/rsc/cache'
import { CSRF_COOKIE } from '@core/utils/csrf'
import { serverLog } from '@core/utils/server-log'

function html(status = 200, extra: Record<string, string> = {}) {
  return vi.fn(
    async (_req: Request) =>
      new Response('<html>page</html>', {
        status,
        headers: { 'Content-Type': 'text/html', 'Set-Cookie': `${CSRF_COOKIE}=fromhandler; Path=/`, ...extra },
      }),
  )
}

function opts(over: Partial<ServePageOptions> = {}): ServePageOptions {
  return {
    store: new MemoryPageStore(),
    cacheEnabled: true,
    ttl: 60,
    swr: 60,
    browserMaxAge: 0,
    maxEntryBytes: 1_000_000,
    sessionCookie: 'fluxstack_session',
    ...over,
  }
}

const req = (path: string, headers: Record<string, string> = {}) => new Request(`http://localhost${path}`, { headers })

describe('isRequestCacheable', () => {
  const base = { cacheEnabled: true, sessionCookie: 'fluxstack_session' }
  it('GET público sem query é cacheável', () => {
    expect(isRequestCacheable(req('/'), base)).toBe(true)
    expect(isRequestCacheable(req('/', { cookie: `${CSRF_COOKIE}=abc` }), base)).toBe(true)
  })
  it('Authorization → não cacheável', () => {
    expect(isRequestCacheable(req('/', { authorization: 'Bearer x' }), base)).toBe(false)
  })
  it('cookie de sessão (configurado ou com cara de sessão) → não cacheável', () => {
    expect(isRequestCacheable(req('/', { cookie: 'fluxstack_session=1' }), base)).toBe(false)
    expect(isRequestCacheable(req('/', { cookie: 'a=1; connect.sid=2' }), base)).toBe(false)
    expect(isRequestCacheable(req('/', { cookie: 'auth_token=2' }), base)).toBe(false)
    expect(isRequestCacheable(req('/', { cookie: 'PHPSESSID=2' }), base)).toBe(false)
  })
  it('query string / no-store / cache desligado → não cacheável', () => {
    expect(isRequestCacheable(req('/?q=1'), base)).toBe(false)
    expect(isRequestCacheable(req('/', { 'cache-control': 'no-store' }), base)).toBe(false)
    expect(isRequestCacheable(req('/'), { ...base, cacheEnabled: false })).toBe(false)
  })
})

describe('servePage', () => {
  it('página só de quem pediu: já montada, sai inteira, com o tamanho; em montagem, sai aos poucos', async () => {
    const cookie = { cookie: 'fluxstack_session=1' }
    const ready = await servePage(req('/', cookie), html(), opts())
    expect(ready.headers.get('content-length')).toBe('17')
    expect(await ready.text()).toBe('<html>page</html>')
    const slow = await servePage(req('/', cookie), async () => new Response(new ReadableStream({})), opts())
    expect(slow.headers.get('content-length')).toBeNull()
    await slow.body!.cancel()
  })

  it('HTML cacheável SEM cookie CSRF: private + Set-Cookie (nunca public)', async () => {
    const o = opts()
    const res = await servePage(req('/'), html(), o)
    expect(res.status).toBe(200)
    expect(res.headers.get('set-cookie')).toContain(`${CSRF_COOKIE}=`)
    expect(res.headers.get('cache-control')).toBe('private, no-cache')
    expect(res.headers.get('vary')).toMatch(/Cookie/)
    expect(res.headers.get('vary')).toMatch(/Authorization/)
    expect(await res.text()).toBe('<html>page</html>')
  })

  it('HTML cacheável COM cookie CSRF: public e sem Set-Cookie; 2ª request é HIT', async () => {
    const o = opts()
    const handler = html()
    const cookie = { cookie: `${CSRF_COOKIE}=abc` }
    const r1 = await servePage(req('/', cookie), handler, o)
    expect(r1.headers.get('cache-control')).toMatch(/^public, s-maxage=60/)
    expect(r1.headers.get('set-cookie')).toBeNull()
    const r2 = await servePage(req('/', cookie), handler, o)
    expect(r2.headers.get('cache-control')).toMatch(/^public/)
    expect(handler).toHaveBeenCalledTimes(1) // HIT
  })

  it('nenhuma resposta tem Set-Cookie junto de Cache-Control public', async () => {
    const o = opts()
    const cases = [
      req('/'),
      req('/', { cookie: `${CSRF_COOKIE}=a` }),
      req('/x.rsc'),
      req('/', { authorization: 'Bearer t' }),
    ]
    for (const r of cases) {
      const res = await servePage(r, html(), o)
      if (res.headers.get('set-cookie')) {
        expect(res.headers.get('cache-control') ?? '').not.toMatch(/public/)
      }
    }
  })

  it('Authorization: não lê nem grava cache, resposta private,no-store', async () => {
    const store = new MemoryPageStore()
    const getSpy = vi.spyOn(store, 'get')
    const setSpy = vi.spyOn(store, 'set')
    const res = await servePage(req('/', { authorization: 'Bearer t' }), html(), opts({ store }))
    expect(getSpy).not.toHaveBeenCalled()
    expect(setSpy).not.toHaveBeenCalled()
    expect(res.headers.get('cache-control')).toBe('private, no-store')
    expect(res.headers.get('vary')).toMatch(/Authorization/)
  })

  it('cookie de sessão: não serve cache público de outro usuário', async () => {
    const o = opts()
    await servePage(req('/', { cookie: `${CSRF_COOKIE}=a` }), html(), o) // popula cache
    const handler = html()
    const res = await servePage(req('/', { cookie: `${CSRF_COOKIE}=a; fluxstack_session=s1` }), handler, o)
    expect(handler).toHaveBeenCalledTimes(1) // renderizou (não usou cache)
    expect(res.headers.get('cache-control')).toBe('private, no-store')
  })

  it('404 do handler: preserva status e não cacheia', async () => {
    const store = new MemoryPageStore()
    const setSpy = vi.spyOn(store, 'set')
    const res = await servePage(req('/naoexiste', { cookie: `${CSRF_COOKIE}=a` }), html(404), opts({ store }))
    expect(res.status).toBe(404)
    expect(setSpy).not.toHaveBeenCalled()
    expect(res.headers.get('cache-control')).toBe('private, no-store')
  })

  // Uma página de 3 MB caía de 210 para 5 visitas por segundo, e nada dizia por quê.
  it('maior que o limite: não é guardada, e o log diz qual página e o que fazer, uma vez só', async () => {
    const warn = vi.spyOn(serverLog, 'warn').mockImplementation(() => {})
    const handler = html()
    const o = opts({ maxEntryBytes: 5 })
    for (let i = 0; i < 3; i++) await (await servePage(req('/enorme'), handler, o)).text()
    expect(handler).toHaveBeenCalledTimes(3)
    expect(warn).toHaveBeenCalledOnce()
    expect(warn.mock.calls[0]?.[0]).toMatch(/\/enorme .*RSC_CACHE_MAX_ENTRY_BYTES/)
    warn.mockRestore()
  })

  // O Redis caía e o site inteiro respondia 500, mesmo sem precisar dele para montar as páginas.
  it('driver fora do ar: a página é montada sem cache, com um aviso só', async () => {
    const log = vi.spyOn(serverLog, 'error').mockImplementation(() => {})
    const down = () => Promise.reject(new Error('fora do ar'))
    const o = opts({ store: { get: down, set: down, delete: down }, registry: new PageCacheRegistry() })
    for (let i = 0; i < 2; i++) {
      const response = await servePage(req('/'), html(), o)
      expect([response.status, await response.text()]).toEqual([200, '<html>page</html>'])
    }
    expect(log.mock.calls.filter(([message]) => message.includes('driver indisponível'))).toHaveLength(1)
    log.mockRestore()
  })

  it('diretiva off da página: não cacheia', async () => {
    const store = new MemoryPageStore()
    const setSpy = vi.spyOn(store, 'set')
    const res = await servePage(
      req('/', { cookie: `${CSRF_COOKIE}=a` }),
      html(200, { 'x-rsc-cache': 'off' }),
      opts({ store }),
    )
    expect(setSpy).not.toHaveBeenCalled()
    expect(res.headers.get('cache-control')).toBe('private, no-store')
    expect(res.headers.get('x-rsc-cache')).toBeNull()
  })

  it('página por pessoa: cada pedido tem o seu render, mesmo sem cookie de sessão e mesmo com uma cópia guardada', async () => {
    const store = new MemoryPageStore()
    const o = opts({ store })
    const session = { cookie: `${CSRF_COOKIE}=abc` }
    await servePage(req('/conta', session), html(), o) // guardada quando a página ainda era igual para todos
    const set = vi.spyOn(store, 'set')
    const handler = vi.fn(async (r: Request) => {
      await new Promise((resolve) => setTimeout(resolve, 5))
      return new Response(r.headers.get('x-quem'), { headers: { 'Content-Type': 'text/html' } })
    })
    const answers = await Promise.all(
      ['ana', 'bia', 'ana'].map(async (who) => {
        const response = await servePage(req('/conta', { ...session, 'x-quem': who }), handler, {
          ...o,
          personal: true,
        })
        return [await response.text(), response.headers.get('cache-control'), response.headers.get('etag')]
      }),
    )
    expect(answers).toEqual(['ana', 'bia', 'ana'].map((who) => [who, 'private, no-store', null]))
    expect(set).not.toHaveBeenCalled()
  })

  it('304 com If-None-Match em HIT público', async () => {
    const o = opts()
    const cookie = `${CSRF_COOKIE}=a`
    const r1 = await servePage(req('/', { cookie }), html(), o)
    const etag = r1.headers.get('etag')!
    const r2 = await servePage(req('/', { cookie, 'if-none-match': etag }), html(), o)
    expect(r2.status).toBe(304)
  })
})

describe('página que declara `cache = {...}`: a cópia serve a todos', () => {
  const base = { cacheEnabled: true, sessionCookie: 'fluxstack_session', shared: true }
  const logged = { cookie: `${CSRF_COOKIE}=a; fluxstack_session=s1` }
  afterEach(() => vi.useRealTimers())

  it('login, Authorization e query não tiram do cache; no-store e cache desligado, sim', () => {
    expect(isRequestCacheable(req('/', logged), base)).toBe(true)
    expect(isRequestCacheable(req('/', { authorization: 'Bearer x' }), base)).toBe(true)
    expect(isRequestCacheable(req('/?utm_source=x'), base)).toBe(true)
    expect(isRequestCacheable(req('/', { 'cache-control': 'no-store' }), base)).toBe(false)
    expect(isRequestCacheable(req('/', logged), { ...base, cacheEnabled: false })).toBe(false)
    expect(isRequestCacheable(req('/', logged), { ...base, shared: false })).toBe(false)
  })

  it('quem está logado, com Authorization ou com query recebe a cópia, com `public` e sem render', async () => {
    const o = opts({ shared: true })
    const handler = html()
    await servePage(req('/loja', { cookie: `${CSRF_COOKIE}=a` }), handler, o)
    for (const request of [
      req('/loja', logged),
      req('/loja?utm_source=x&q=1', logged),
      req('/loja.rsc', logged),
      req('/loja', { cookie: `${CSRF_COOKIE}=a`, authorization: 'Bearer t' }),
    ]) {
      const res = await servePage(request, handler, o)
      expect(res.headers.get('cache-control')).toBe('public, s-maxage=60, stale-while-revalidate=60')
      expect(res.headers.get('set-cookie')).toBeNull()
      expect(res.headers.get('vary')).toBe('Cookie, Authorization')
    }
    expect(handler).toHaveBeenCalledTimes(2) // o HTML e o .rsc, uma vez cada
  })

  it('logado sem o cookie CSRF: recebe a cópia com o cookie, e por isso sem `public`', async () => {
    const o = opts({ shared: true })
    const handler = html()
    await servePage(req('/loja', { cookie: `${CSRF_COOKIE}=a` }), handler, o)
    const res = await servePage(req('/loja', { cookie: 'fluxstack_session=s1' }), handler, o)
    expect(res.headers.get('set-cookie')).toContain(`${CSRF_COOKIE}=`)
    expect(res.headers.get('cache-control')).not.toMatch(/public/)
    expect(handler).toHaveBeenCalledTimes(1)
  })

  it('logado também recebe a cópia vencida, enquanto ela é remontada', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    const store = new MemoryPageStore()
    const registry = new PageCacheRegistry()
    const o = opts({ store, registry, shared: true })
    const handler = html(200, { 'x-rsc-cache': 'ttl:60' })
    registry.configure({ store: () => store, rebuild: () => producePage(req('/loja'), handler, o) })
    await servePage(req('/loja', logged), handler, o)
    vi.setSystemTime(Date.now() + 61_000)
    const stale = await servePage(req('/loja', logged), handler, o)
    expect(stale.headers.get('cache-control')).toBe('public, s-maxage=1, stale-while-revalidate=0')
    expect(handler).toHaveBeenCalledTimes(1)
    await registry.idle()
    expect(handler).toHaveBeenCalledTimes(2)
  })

  it('o render que vai para o cache não recebe cookie, Authorization nem a query de quem pediu', async () => {
    const seen: string[] = []
    const handler = vi.fn(async (r: Request) => {
      seen.push([r.url, r.headers.get('cookie'), r.headers.get('authorization')].join(' '))
      return new Response('<p>loja</p>', { headers: { 'Content-Type': 'text/html' } })
    })
    const headers = { cookie: `${CSRF_COOKIE}=a; fluxstack_session=s1; nome=ana`, authorization: 'Bearer segredo' }
    await servePage(req('/loja?de=ana', headers), handler, opts({ shared: true }))
    await servePage(req('/sobre', { cookie: `${CSRF_COOKIE}=a; nome=ana` }), handler, opts())
    expect(seen).toEqual(['http://localhost/loja  ', 'http://localhost/sobre  '])
  })

  /**
   * 24 pessoas ao mesmo tempo, cada uma com um segredo no cookie, no `Authorization` e na query, numa página que
   * é descartada no meio de cada rodada. Devolve os segredos alheios que alguém recebeu.
   */
  async function crowd(serve: (request: Request) => Promise<Response>, between: () => Promise<void>) {
    const leaks: string[] = []
    for (let round = 0; round < 6; round++) {
      const visits = Array.from({ length: 24 }, async (_, i) => {
        const secret = `S${i}x${Math.random().toString(36).slice(2, 8)}`
        const cookie = `${CSRF_COOKIE}=a; nome=${secret}${i % 3 === 1 ? '; fluxstack_session=' + secret : ''}`
        const headers: Record<string, string> = i % 3 === 2 ? { cookie, authorization: `Bearer ${secret}` } : { cookie }
        const path = (i % 2 ? '/loja.rsc' : '/loja') + (i % 4 === 0 ? `?de=${secret}` : '')
        if (i === 12) await between()
        const response = await serve(req(path, headers))
        const text = (await response.text()) + JSON.stringify([...response.headers])
        for (const found of text.match(/S\d+x[a-z0-9]{6}/g) ?? []) if (found !== secret) leaks.push(found)
      })
      await Promise.all(visits)
    }
    return leaks
  }
  /** A pior página possível: escreve tudo o que recebe de quem pediu. */
  const indiscreet = async (r: Request) => {
    await new Promise((resolve) => setTimeout(resolve, Math.random() * 5))
    const body = `<p>${r.url} ${r.headers.get('cookie')} ${r.headers.get('authorization')}</p>`
    return new Response(body, { headers: { 'Content-Type': 'text/html', 'x-rsc-cache': 'ttl:1' } })
  }

  it('24 pessoas juntas, com sessão, Authorization e query: ninguém recebe o segredo de outra', async () => {
    const registry = new PageCacheRegistry()
    const store = new MemoryPageStore()
    const o = opts({ store, registry, shared: true })
    registry.configure({ store: () => store, rebuild: () => producePage(req('/loja'), indiscreet, o) })
    const leaks = await crowd(
      (request) => servePage(request, indiscreet, o),
      () => registry.invalidatePath('/loja'),
    )
    expect(leaks).toEqual([])
  })

  it('controle: um cache que guarda a página de quem chegou primeiro é acusado pelo mesmo teste', async () => {
    const copies = new Map<string, string>()
    const leaks = await crowd(
      async (request) => {
        const { pathname } = new URL(request.url)
        if (!copies.has(pathname)) copies.set(pathname, await (await indiscreet(request)).text())
        return new Response(copies.get(pathname))
      },
      async () => copies.clear(),
    )
    expect(leaks.length).toBeGreaterThan(0)
  })
})

describe('primeira visita: a página pública que só ganhou o cookie CSRF pode voltar pelo cache do navegador', () => {
  const NO_STORE = 'private, no-store'
  const withCsrf = `${CSRF_COOKIE}=a`
  /** Deixa a cópia guardada, como depois da primeira visita de alguém. */
  async function warm(o: ServePageOptions, path = '/loja') {
    await servePage(req(path, { cookie: withCsrf }), html(), o)
  }

  it('anônimo sem o cookie, com a cópia guardada: `private, no-cache`, com o cookie e o ETag, nunca `public`', async () => {
    const o = opts()
    await warm(o)
    const res = await servePage(req('/loja'), html(), o)
    expect(res.headers.get('cache-control')).toBe('private, no-cache')
    expect(res.headers.get('set-cookie')).toContain(`${CSRF_COOKIE}=`)
    expect(res.headers.get('etag')).toBeTruthy()
    expect(res.headers.get('vary')).toBe('Cookie, Authorization')
  })

  it('segurança: com sessão ou Authorization, a resposta nunca é `no-cache`; com cookie novo, é `no-store`', async () => {
    const people: Record<string, string>[] = [
      { cookie: 'fluxstack_session=s1' },
      { cookie: `${withCsrf}; fluxstack_session=s1` },
      { cookie: 'connect.sid=s1' },
      { authorization: 'Bearer t' },
      { cookie: withCsrf, authorization: 'Bearer t' },
    ]
    const pages: Partial<ServePageOptions>[] = [{}, { shared: true }, { personal: true }]
    for (const page of pages) {
      for (const warmed of [true, false]) {
        for (const headers of people) {
          for (const path of ['/loja', '/loja?q=1', '/loja.rsc']) {
            const o = opts(page)
            if (warmed) await warm(o)
            const res = await servePage(req(path, headers), html(), o)
            const control = res.headers.get('cache-control') ?? ''
            const where = JSON.stringify({ page, warmed, headers, path })
            expect(control, where).not.toContain('no-cache')
            // Só a cópia de uma página com `cache` declarado sai `public` para quem está logado, e sem cookie.
            if (control !== NO_STORE) {
              expect(page.shared, where).toBe(true)
              expect(control, where).toMatch(/^public/)
              expect(res.headers.get('set-cookie'), where).toBeNull()
            }
          }
        }
      }
    }
  })

  it('o resto continua `no-store`: página por pessoa, 404, `off`, query e página ainda em envio', async () => {
    const o = opts()
    await warm(o)
    const personal = await servePage(req('/loja'), html(), { ...o, personal: true })
    expect(personal.headers.get('cache-control')).toBe(NO_STORE)
    expect((await servePage(req('/nada'), html(404), o)).headers.get('cache-control')).toBe(NO_STORE)
    const off = await servePage(req('/off'), html(200, { 'x-rsc-cache': 'off' }), o)
    expect(off.headers.get('cache-control')).toBe(NO_STORE)
    expect((await servePage(req('/loja?q=1'), html(), o)).headers.get('cache-control')).toBe(NO_STORE)

    // Render que demora: sai aos poucos, e ainda não se sabe se vai dar certo.
    const slow = async () => {
      const body = new ReadableStream<Uint8Array>({
        async start(controller) {
          controller.enqueue(new TextEncoder().encode('<p>começo</p>'))
          await new Promise((resolve) => setTimeout(resolve, 40))
          controller.close()
        },
      })
      return new Response(body, { headers: { 'Content-Type': 'text/html' } })
    }
    const registry = new PageCacheRegistry()
    const sent = await servePage(req('/lenta'), slow, opts({ registry }))
    expect(sent.headers.get('cache-control')).toBe(NO_STORE)
    expect(sent.headers.get('set-cookie')).toContain(`${CSRF_COOKIE}=`)
    await sent.text()
  })
})

describe('`Set-Cookie` nunca sai com `public` numa página', () => {
  const page = (headers: Record<string, string>) => keepCookiePrivate(new Response('<p>oi</p>', { headers }))
  const PUBLIC = 'public, s-maxage=60, stale-while-revalidate=60'

  it('página `public` que ganhou um cookie no caminho vira `private, no-store`', () => {
    for (const type of ['text/html; charset=utf-8', 'text/x-component;charset=utf-8']) {
      const res = page({ 'Content-Type': type, 'Cache-Control': PUBLIC, 'Set-Cookie': 'sessao=1; Path=/' })
      expect(res.headers.get('cache-control')).toBe('private, no-store')
      expect(res.headers.get('set-cookie')).toBe('sessao=1; Path=/')
    }
  })

  it('sem cookie, sem `public` ou fora de página: fica como está', () => {
    expect(page({ 'Content-Type': 'text/html', 'Cache-Control': PUBLIC }).headers.get('cache-control')).toBe(PUBLIC)
    const dynamic = page({ 'Content-Type': 'text/html', 'Cache-Control': 'private, no-cache', 'Set-Cookie': 'a=1' })
    expect(dynamic.headers.get('cache-control')).toBe('private, no-cache')
    const api = page({ 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=60', 'Set-Cookie': 'a=1' })
    expect(api.headers.get('cache-control')).toBe('public, max-age=60')
  })

  it('resposta com headers que não podem ser alterados é refeita', async () => {
    const frozen = Response.redirect('http://localhost/x') // headers imutáveis
    expect(() => frozen.headers.set('x', '1')).toThrow()
    const source = new Response('<p>oi</p>', {
      headers: { 'Content-Type': 'text/html', 'Cache-Control': PUBLIC, 'Set-Cookie': 'a=1' },
    })
    Object.defineProperty(source.headers, 'set', { value: frozen.headers.set.bind(frozen.headers) })
    const res = keepCookiePrivate(source)
    expect(res.headers.get('cache-control')).toBe('private, no-store')
    expect(await res.text()).toBe('<p>oi</p>')
  })
})

describe('inversão de dependência core → app', () => {
  it('plugin RSC não importa @server/* nem @client/*', () => {
    for (const f of [
      'core/plugins/built-in/rsc/index.ts',
      'core/plugins/built-in/rsc/cache.ts',
      'core/plugins/built-in/rsc/serve.ts',
      'core/utils/csrf-cookie.ts',
    ]) {
      const src = readFileSync(f, 'utf8')
      expect(src, f).not.toMatch(/from ['"]@server\//)
      expect(src, f).not.toMatch(/from ['"]@client\//)
      expect(src, f).not.toMatch(/from ['"]@app\//)
    }
  })
})
