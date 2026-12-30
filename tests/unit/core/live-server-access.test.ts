import { expect, it, vi } from 'vitest'
import type { LiveServer } from '@fluxstack/live'

it('getLiveServer enxerga o servidor de outra cópia do módulo: Server Actions rodam numa', async () => {
  const server = await import('@core/server/live/live-server')
  vi.resetModules()
  const action = await import('@core/server/live/live-server')
  expect(action.getLiveServer).not.toBe(server.getLiveServer)
  expect(action.getLiveServer()).toBeNull()
  const fake = {} as LiveServer
  server.setLiveServer(fake)
  expect(action.getLiveServer()).toBe(fake)
})
