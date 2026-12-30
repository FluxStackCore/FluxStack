// O que uma Server Action enxerga da requisição, e onde isso NÃO pode aparecer.
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  actionRequest,
  currentRequest,
  openAction,
  pageRequest,
  pageVisitor,
} from '@core/plugins/built-in/rsc/action-context'
import { MemoryPageStore } from '@core/plugins/built-in/rsc/cache'
import { PageCacheRegistry, pageCacheRegistry } from '@core/plugins/built-in/rsc/revalidate'
import { cached, revalidateTag } from '@server/cache'

const open = (cookie = 'sessao=abc; nome=Jo%C3%A3o') =>
  openAction(new Request('http://app.com/blog.rsc?p=2', { method: 'POST', headers: { cookie } }), '10.0.0.1')

afterEach(() => pageCacheRegistry.configure(null))

describe('actionRequest()', () => {
  it('lê cookies, headers, endereço e IP', async () => {
    const seen = await open().run(async () => {
      const { cookies, headers, url, ip } = actionRequest()
      return [cookies.get('sessao'), cookies.get('nome'), cookies.get('outro'), headers.has('cookie'), url.href, ip]
    })
    expect(seen).toEqual(['abc', 'João', undefined, true, 'http://app.com/blog?p=2', '10.0.0.1'])
  })

  it('grava e apaga cookies, com padrões seguros; a leitura seguinte vê o novo', async () => {
    const action = open()
    const seen = await action.run(async () => {
      const { cookies } = actionRequest()
      cookies.set('tema', 'azul; escuro')
      cookies.set('id', '1', { httpOnly: false, sameSite: 'strict', maxAge: 60, secure: true })
      cookies.delete('sessao')
      return [cookies.get('tema'), cookies.get('sessao')]
    })
    expect(seen).toEqual(['azul; escuro', undefined])
    expect(action.setCookies()).toEqual([
      'tema=azul%3B%20escuro; Path=/; SameSite=Lax; HttpOnly',
      'id=1; Path=/; SameSite=Strict; Max-Age=60; Secure',
      'sessao=; Path=/; SameSite=Lax; Max-Age=0; HttpOnly',
    ])
  })

  it('recusa nome, path ou domínio que injete atributos', async () => {
    await open().run(async () => {
      const { cookies } = actionRequest()
      expect(() => cookies.set('a=b', '1')).toThrow(/cookie/)
      expect(() => cookies.set('a\r\nSet-Cookie', '1')).toThrow(/cookie/)
      expect(() => cookies.set('a', '1', { path: '/; Domain=x' })).toThrow(/cookie/)
      expect(() => cookies.set('a', '1', { domain: 'x\r\ny' })).toThrow(/cookie/)
    })
  })

  it('gravar depois da resposta é erro, não silêncio', async () => {
    const action = open()
    const { cookies } = await action.run(async () => actionRequest())
    action.setCookies()
    expect(() => cookies.set('a', '1')).toThrow(/resposta/)
  })

  it('fora de uma ação: erro claro', () => {
    expect(() => actionRequest()).toThrow(/Server Action/)
  })
})

describe('pageRequest(): página por pessoa', () => {
  const page = (headers: Record<string, string> = { cookie: 'sessao=abc' }) =>
    pageVisitor(new Request('http://app.com/conta.rsc?q=azul', { headers }))

  it('lê a requisição, também depois de um await, e não grava', async () => {
    const seen = await page({ cookie: 'sessao=abc', 'x-fluxstack-visitor-ip': '10.0.0.9' })(async () => {
      await new Promise((resolve) => setTimeout(resolve, 5))
      const { cookies, searchParams, url, ip, headers } = pageRequest()
      expect(() => currentRequest().cookies.set('a', '1')).toThrow(/Server Action/)
      return [cookies.get('sessao'), searchParams.get('q'), url.pathname, ip, headers.has('x-fluxstack-visitor-ip')]
    })
    expect(seen).toEqual(['abc', 'azul', '/conta', '10.0.0.9', false])
  })

  it('uma não serve no lugar da outra, e fora das duas o erro diz o que fazer', async () => {
    expect(() => page()(() => actionRequest())).toThrow(/Server Action/)
    expect(() => open().run(() => pageRequest())).toThrow(/cache = false/)
    expect(() => currentRequest()).toThrow(/cache = false/)
  })

  it('depois da ação, a página vê os cookies que ela gravou', async () => {
    const action = open()
    await action.run(async () => actionRequest().cookies.set('sessao', 'nova'))
    expect(action.visitor(() => pageRequest().cookies.get('sessao'))).toBe('nova')
  })

  it('cached() chamado por ela não enxerga quem pediu, nem com o driver fora do ar', async () => {
    const who = cached(async () => currentRequest().cookies.get('sessao') ?? '', { key: 'quem-e' })
    await expect(page()(() => who())).rejects.toThrow(/igual para todos/)
    const broken = new MemoryPageStore()
    broken.get = () => Promise.reject(new Error('fora do ar'))
    pageCacheRegistry.configure({ store: () => broken })
    vi.spyOn(console, 'error').mockImplementation(() => {})
    await expect(page()(() => who())).rejects.toThrow(/igual para todos/)
  })
})

describe('isolamento do cache', () => {
  const peek = () => {
    try {
      return actionRequest().cookies.get('sessao') ?? 'sem'
    } catch {
      return 'fora'
    }
  }

  it('função guardada com cached() não enxerga a requisição', async () => {
    const secret = cached(async () => peek(), { key: 'acao-segredo', tags: ['acao-segredo'] })
    expect(await open().run(() => secret())).toBe('fora')
  })

  it('página remontada por revalidateTag() dentro da ação não enxerga a requisição', async () => {
    const store = new MemoryPageStore()
    const seen: string[] = []
    const render = async () => {
      seen.push(peek())
      return { page: { html: '', etag: '', contentType: 'text/html', tags: ['x'] }, ttl: 0, store: true }
    }
    const produce = () => pageCacheRegistry.produce(store, 'rsc:page:html:/a', render)
    pageCacheRegistry.configure({ store: () => store, rebuild: produce })
    await produce()
    await open().run(() => revalidateTag('x'))
    await pageCacheRegistry.idle()
    expect(seen).toEqual(['fora', 'fora'])
  })

  it('nem o render direto feito dentro da ação', async () => {
    const seen: string[] = []
    await open().run(() =>
      new PageCacheRegistry().produce(new MemoryPageStore(), 'rsc:page:html:/b', async () => {
        seen.push(peek())
        return { response: new Response('') }
      }),
    )
    expect(seen).toEqual(['fora'])
  })
})
