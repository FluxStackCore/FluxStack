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
    const { isOutdated } = await import('@client/src/framework/version')
    expect(isOutdated(from('/assets/index-2.js'))).toBe(false)
  })

  it('em produção compara com o arquivo desta aba', async () => {
    vi.stubEnv('DEV', false)
    const { isOutdated } = await import('@client/src/framework/version')
    expect(isOutdated(from('/assets/index-2.js'))).toBe(true)
    expect(isOutdated(from())).toBe(false)
    vi.unstubAllEnvs()
  })

  it('recarrega uma vez por endereço e troca de versão, mesmo depois da recarga', async () => {
    const { mayReload } = await import('@client/src/framework/version')
    expect(mayReload('/a.rsc', from('/2.js'))).toBe(true)
    vi.resetModules()
    const again = (await import('@client/src/framework/version')).mayReload
    expect(again('/a.rsc', from('/2.js'))).toBe(false)
    expect(again('/b.rsc', from('/2.js'))).toBe(true)
    expect(again('/a.rsc', from('/3.js'))).toBe(true)
  })
})
