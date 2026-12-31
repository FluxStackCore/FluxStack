import { test, expect } from '@playwright/test'
import {
  recordLiveTraffic,
  openCounterAndIncrement,
  assertRealtimeBetweenClients,
  assertReconnectsAfterOffline,
  assertFollowsSiteLogin,
} from './helpers'

// Servidor :3102 com cliente VITE_LIVE_TRANSPORT=http (long-polling + POST).
test.describe('Transporte HTTP (long-polling)', () => {
  test('/counter conecta e incrementa via HTTP long-polling', async ({ page }) => {
    const traffic = recordLiveTraffic(page)
    await openCounterAndIncrement(page)

    expect(traffic.has('GET', '/api/live/http'), 'abre sessão HTTP').toBe(true)
    expect(traffic.has('GET', '/api/live/http/poll'), 'faz long-poll').toBe(true)
    expect(traffic.count('POST', '/api/live/http/send'), 'actions saem por POST /http/send').toBeGreaterThanOrEqual(2)
    expect(traffic.has('GET', '/api/live/sse'), 'não usa SSE').toBe(false)
    expect(traffic.liveSockets, 'nenhum WebSocket em /api/live').toEqual([])
  })

  test('tempo real entre dois clientes em /shared-counter', async ({ browser }) => {
    const ctxA = await browser.newContext()
    const ctxB = await browser.newContext()
    try {
      const a = await ctxA.newPage()
      const b = await ctxB.newPage()
      const ta = recordLiveTraffic(a)
      const tb = recordLiveTraffic(b)
      await assertRealtimeBetweenClients(a, b)
      for (const t of [ta, tb]) {
        expect(t.has('GET', '/api/live/http/poll')).toBe(true)
        expect(t.has('GET', '/api/live/sse')).toBe(false)
        expect(t.liveSockets).toEqual([])
      }
    } finally {
      await ctxA.close()
      await ctxB.close()
    }
  })

  test('reconecta após queda de rede e a ação seguinte funciona', async ({ page, context }) => {
    const traffic = recordLiveTraffic(page)
    await assertReconnectsAfterOffline(page, (off) => context.setOffline(off))
    // Reconectou abrindo outra sessão HTTP.
    expect(traffic.count('GET', '/api/live/http')).toBeGreaterThanOrEqual(2)
    expect(traffic.has('GET', '/api/live/sse')).toBe(false)
  })

  test('o login do site vale no Live, e sair vale nas outras abas', async ({ context }) => {
    await assertFollowsSiteLogin(context)
  })
})
