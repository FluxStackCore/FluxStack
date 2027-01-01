// @vitest-environment jsdom
// Aba de um build recebendo página de outro.
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { BUILD_HEADER } from '@core/utils/rsc-action'

const from = (build?: string) => new Response(null, build ? { headers: { [BUILD_HEADER]: build } } : {})

beforeEach(() => {
  window.sessionStorage.clear()
  vi.resetModules()
})

describe('versão', () => {
  it('em dev, e com servidor que não informa o build, nada é desatualizado', async () => {
    const { isOutdated } = await import('@core/client/framework/version')
    expect(isOutdated(from('/assets/index-2.js'))).toBe(false)
  })

  it('em produção compara com o arquivo desta aba', async () => {
    vi.stubEnv('DEV', false)
    const { isOutdated } = await import('@core/client/framework/version')
    expect(isOutdated(from('/assets/index-2.js'))).toBe(true)
    expect(isOutdated(from())).toBe(false)
    vi.unstubAllEnvs()
  })

  it('recarrega uma vez por endereço e troca de versão, mesmo depois da recarga', async () => {
    const { mayReload } = await import('@core/client/framework/version')
    expect(mayReload('/a.rsc', from('/2.js'))).toBe(true)
    vi.resetModules()
    const again = (await import('@core/client/framework/version')).mayReload
    expect(again('/a.rsc', from('/2.js'))).toBe(false)
    expect(again('/b.rsc', from('/2.js'))).toBe(true)
    expect(again('/a.rsc', from('/3.js'))).toBe(true)
  })

  it('`import()` que falha: recarrega uma vez, e só se o JavaScript desta aba saiu do servidor', async () => {
    vi.stubEnv('DEV', false)
    const reload = vi.fn()
    const listen = vi.spyOn(window, 'addEventListener')
    vi.stubGlobal(
      'window',
      new Proxy(window, { get: (it, name) => (name === 'location' ? { reload } : Reflect.get(it, name, it)) }),
    )
    const answers: Array<() => Promise<Response>> = []
    vi.stubGlobal('fetch', () => answers.shift()!())
    const { reloadWhenOutdated } = await import('@core/client/framework/version')
    reloadWhenOutdated()
    const failed = listen.mock.calls.find(([name]) => name === 'vite:preloadError')![1] as () => void
    const reloadsWith = async (answer: () => Promise<Response>) => {
      answers.push(answer)
      failed()
      await new Promise((resolve) => setTimeout(resolve))
      return reload.mock.calls.length
    }
    expect(await reloadsWith(() => Promise.reject(new TypeError('sem rede')))).toBe(0)
    expect(await reloadsWith(async () => new Response())).toBe(0)
    expect(await reloadsWith(async () => new Response(null, { status: 404 }))).toBe(1)
    expect(await reloadsWith(async () => new Response(null, { status: 404 }))).toBe(1)
    vi.unstubAllGlobals()
    vi.unstubAllEnvs()
  })
})
