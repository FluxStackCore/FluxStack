// O que é montado para todos (página guardada, `cached()`) roda fora de TODO contexto de quem disparou o cálculo:
// o do pedido da página, o do render do React (`cache()`) e o que o app puser em volta com AsyncLocalStorage.
// O `cache()` do React precisa do servidor de verdade: tests/integration/rsc/personal-leak.test.ts.
import { AsyncLocalStorage } from 'node:async_hooks'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { MemoryPageStore, PAGE_CACHE_PREFIX, type CachedPage } from '@core/plugins/built-in/rsc/cache'
import { PageCacheRegistry, pageCacheRegistry } from '@core/plugins/built-in/rsc/revalidate'
import { servePage, type ServePageOptions } from '@core/plugins/built-in/rsc/serve'
import { currentScope as currentRequest, newScope as newRequest, runInScope } from '@core/utils/request-scope'
import { cached } from '@server/cache'

/** Como um app faria: quem pediu, guardado em volta de todo o pedido. */
const who = new AsyncLocalStorage<string>()
const seen = () => who.getStore() ?? 'ninguém'

afterEach(() => {
  pageCacheRegistry.configure(null)
  vi.restoreAllMocks()
})

describe('contexto que o app põe em volta do pedido', () => {
  it('não entra na página guardada, nem na que ainda está em envio', async () => {
    const store = new MemoryPageStore()
    const options: ServePageOptions = {
      store,
      registry: new PageCacheRegistry(),
      cacheEnabled: true,
      shared: true,
      ttl: 60,
      swr: 60,
      browserMaxAge: 0,
      maxEntryBytes: 1e6,
      sessionCookie: 's',
    }
    const handler = async () => {
      await new Promise((resolve) => setTimeout(resolve, 30)) // passa do prazo de página inteira: sai em envio
      return new Response(`<html><body>página de ${seen()}</body></html>`, { headers: { 'content-type': 'text/html' } })
    }
    const visit = (name: string) =>
      who.run(name, async () => (await servePage(new Request('http://x/p'), handler, options)).text())
    expect(await visit('Ana')).toContain('página de ninguém')
    expect(await visit('Bia')).toContain('página de ninguém')
    expect((await store.get<CachedPage>(`${PAGE_CACHE_PREFIX}html:/p`))?.html).toContain('página de ninguém')
  })

  it('não entra no dado de `cached()`, nem com o driver fora do ar', async () => {
    pageCacheRegistry.configure({ store: () => new MemoryPageStore() })
    const data = cached(async () => `dado de ${seen()}`, { key: 'contexto:dado' })
    expect(await who.run('Ana', () => data())).toBe('dado de ninguém')
    expect(await who.run('Bia', () => data())).toBe('dado de ninguém')

    vi.spyOn(console, 'error').mockImplementation(() => {})
    const broken = { get: () => Promise.reject(new Error('fora')), set: async () => {}, delete: async () => false }
    pageCacheRegistry.configure({ store: () => broken })
    const other = cached(async () => `dado de ${seen()}`, { key: 'contexto:sem-driver' })
    expect(await who.run('Ana', () => other())).toBe('dado de ninguém')
  })

  it('o pedido continua conhecido lá dentro: o id nos logs e o `after()` seguem valendo', async () => {
    pageCacheRegistry.configure({ store: () => new MemoryPageStore() })
    const request = newRequest('pedido-1')
    const outer = cached(async () => `${currentRequest()?.id} > ${await inner()}`, { key: 'contexto:fora' })
    const inner = cached(async () => `${currentRequest()?.id}`, { key: 'contexto:dentro' })
    expect(await runInScope(request, () => who.run('Ana', () => outer()))).toBe('pedido-1 > pedido-1')
  })
})
