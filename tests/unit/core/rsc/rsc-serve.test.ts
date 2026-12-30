// Itens 3 e 4 da auditoria: cache de página RSC.
//  (a) nunca cachear/servir como public requests com Authorization ou cookie de sessão
//  (b) Set-Cookie nunca junto de Cache-Control: public; Vary: Cookie, Authorization
//  (c) respostas não-200 (ex.: 404) não são cacheadas e preservam o status
// E o contrato (CacheDriver/helpers/CSRF) mora no core, sem importar @server/@client.
import { describe, it, expect, vi } from 'vitest'
import { readFileSync } from 'fs'
import { servePage, type ServePageOptions } from '@core/plugins/built-in/rsc/serve'
import { MemoryPageStore, isRequestCacheable } from '@core/plugins/built-in/rsc/cache'
import { CSRF_COOKIE } from '@core/utils/csrf'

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
  it('HTML cacheável SEM cookie CSRF: private,no-store + Set-Cookie (nunca public)', async () => {
    const o = opts()
    const res = await servePage(req('/'), html(), o)
    expect(res.status).toBe(200)
    expect(res.headers.get('set-cookie')).toContain(`${CSRF_COOKIE}=`)
    expect(res.headers.get('cache-control')).toBe('private, no-store')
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
