import { describe, it, expect, vi, beforeAll, beforeEach, afterEach } from 'vitest'

/**
 * Tests for registerAuthProvider (#84).
 *
 * When the LiveComponents plugin has not been initialized yet,
 * registerAuthProvider should buffer the provider in pendingAuthProviders.
 * When liveServer is available, it should delegate directly to liveServer.useAuth().
 */

describe('registerAuthProvider (#84)', () => {
  // Aquecimento do cache de transform do Vite. Causa real dos timeouts antigos:
  // `core/server/live/index.ts` importa `@fluxstack/live`, que o
  // vite-tsconfig-paths resolve para o SOURCE do monorepo (../fluxstack-live/
  // packages/core/src, ~60 arquivos .ts). Com `vi.resetModules()`, o 1º import
  // dinâmico transformava esse grafo inteiro DENTRO do teste (5-6s no Windows,
  // > testTimeout de 5s). O cache de transform sobrevive ao resetModules, então
  // pagamos o custo uma vez aqui, num hook com timeout próprio, e os testes
  // medem só o comportamento.
  beforeAll(async () => {
    vi.doMock('../../../core/server/live/websocket-plugin', () => ({
      liveServer: null,
      pendingAuthProviders: [],
    }))
    await import('../../../core/server/live/index')
    vi.doUnmock('../../../core/server/live/websocket-plugin')
  }, 60_000)

  beforeEach(() => {
    vi.resetModules()
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('buffers provider when liveServer is null', async () => {
    const pending: any[] = []
    vi.doMock('../../../core/server/live/websocket-plugin', () => ({
      liveServer: null,
      pendingAuthProviders: pending,
    }))
    const { registerAuthProvider } = await import('../../../core/server/live/index')

    const fakeProvider = { name: 'fake', authenticate: vi.fn() }
    registerAuthProvider(fakeProvider)

    expect(pending).toHaveLength(1)
    expect(pending[0]).toBe(fakeProvider)
  })

  it('delegates to liveServer.useAuth when initialized', async () => {
    const useAuth = vi.fn()
    vi.doMock('../../../core/server/live/websocket-plugin', () => ({
      liveServer: { useAuth },
      pendingAuthProviders: [],
    }))
    const { registerAuthProvider } = await import('../../../core/server/live/index')

    const fakeProvider = { name: 'fake', authenticate: vi.fn() }
    registerAuthProvider(fakeProvider)

    expect(useAuth).toHaveBeenCalledWith(fakeProvider)
  })
})
