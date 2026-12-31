import { test, expect } from '@playwright/test'
import {
  counterCard,
  counterValue,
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

  // Em HTTP/1.1 o navegador abre 6 conexões por site, somando as abas, e cada aba em SSE prende
  // uma: a 7ª aba não carregava. Só 4 ficam com o stream; as outras conectam por WebSocket.
  test('8 abas do mesmo navegador carregam: 4 em SSE e 4 em WebSocket', async ({ context }) => {
    test.setTimeout(120_000)
    const open = async () => {
      const page = await context.newPage()
      const traffic = recordLiveTraffic(page)
      await page.goto('/counter', { timeout: 30_000 })
      await expect(counterCard(page, 'Estado local').getByText('Conectado')).toBeVisible({ timeout: 30_000 })
      return { page, traffic }
    }
    const kind = (tab: Awaited<ReturnType<typeof open>>) =>
      tab.traffic.liveSockets.length > 0 ? 'websocket' : tab.traffic.has('GET', '/api/live/sse') ? 'sse' : 'nenhum'

    const tabs: Awaited<ReturnType<typeof open>>[] = []
    for (let i = 0; i < 8; i++) tabs.push(await open())
    expect(tabs.map(kind)).toEqual(['sse', 'sse', 'sse', 'sse', 'websocket', 'websocket', 'websocket', 'websocket'])

    // A última aba funciona de verdade, e não só abriu.
    const last = counterCard(tabs[7]!.page, 'Estado local')
    const before = await counterValue(last)
    await last.getByRole('button', { name: 'Aumentar Estado local' }).click()
    await expect.poll(() => counterValue(last)).toBe(before + 1)

    // Fechar uma das 4 primeiras libera a vaga para a próxima aba.
    await tabs[1]!.page.close()
    expect(kind(await open())).toBe('sse')
  })
})
