// O que uma Server Action enxerga da requisição, e onde isso NÃO pode aparecer.
import { afterEach, describe, expect, it } from 'vitest'
import { actionRequest, openAction } from '@core/plugins/built-in/rsc/action-context'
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
