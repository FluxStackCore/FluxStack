import { test, expect } from '@playwright/test'
import {
  recordLiveTraffic,
  openCounterAndIncrement,
  assertRealtimeBetweenClients,
  assertReconnectsAfterOffline,
  assertFollowsSiteLogin,
} from './helpers'

// Servidor padrão (:3000): cliente VITE_LIVE_TRANSPORT=sse (cadeia sse→http),
// servidor com SSE e HTTP ligados. O esperado é ficar no SSE.
test.describe('Transporte SSE (padrão)', () => {
  test('/counter conecta e incrementa via SSE, sem WebSocket de Live', async ({ page }) => {
    const traffic = recordLiveTraffic(page)
    await openCounterAndIncrement(page)

    expect(traffic.has('GET', '/api/live/sse'), 'abre o stream SSE').toBe(true)
    expect(traffic.count('POST', '/api/live/sse/send'), 'actions saem por POST /sse/send').toBeGreaterThanOrEqual(2)
    expect(traffic.liveSockets, 'nenhum WebSocket em /api/live').toEqual([])
    expect(traffic.has('GET', '/api/live/http/poll'), 'não desce para HTTP').toBe(false)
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
        expect(t.has('GET', '/api/live/sse')).toBe(true)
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
    // Reconectou abrindo outro stream SSE (não desceu para HTTP).
    expect(traffic.count('GET', '/api/live/sse')).toBeGreaterThanOrEqual(2)
    expect(traffic.has('GET', '/api/live/http/poll')).toBe(false)
  })

  test('o login do site vale no Live, e sair vale nas outras abas', async ({ context }) => {
    await assertFollowsSiteLogin(context)
  })
})
