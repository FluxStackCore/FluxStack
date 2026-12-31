import { test, expect } from '@playwright/test'
import {
  recordLiveTraffic,
  openCounterAndIncrement,
  assertReconnectsAfterOffline,
  assertFollowsSiteLogin,
} from './helpers'

// Servidor :3101 com cliente VITE_LIVE_TRANSPORT=websocket (cadeia websocket→sse→http).
test.describe('Transporte WebSocket', () => {
  test('/counter conecta e incrementa via WebSocket em /api/live/ws', async ({ page }) => {
    const traffic = recordLiveTraffic(page)
    await openCounterAndIncrement(page)

    expect(traffic.liveSockets, 'WebSocket de Live aberto').toContain('/api/live/ws')
    expect(traffic.has('GET', '/api/live/sse'), 'não usa SSE').toBe(false)
    expect(traffic.has('POST', '/api/live/sse/send')).toBe(false)
    expect(traffic.has('GET', '/api/live/http/poll'), 'não usa HTTP').toBe(false)
  })

  test('reconecta após queda de rede e a ação seguinte funciona', async ({ page, context }) => {
    const traffic = recordLiveTraffic(page)
    await assertReconnectsAfterOffline(page, (off) => context.setOffline(off))
    // Reconectou abrindo outro WebSocket (não desceu para SSE/HTTP).
    expect(traffic.liveSockets.filter((p) => p === '/api/live/ws').length).toBeGreaterThanOrEqual(2)
    expect(traffic.has('GET', '/api/live/sse')).toBe(false)
  })

  test('o login do site vale no Live, e sair vale nas outras abas', async ({ context }) => {
    await assertFollowsSiteLogin(context)
  })
})
