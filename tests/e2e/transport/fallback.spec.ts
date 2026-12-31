import { test, expect } from '@playwright/test'
import { recordLiveTraffic, openCounterAndIncrement, assertFollowsSiteLogin } from './helpers'

// Servidor :3103 com LIVE_SSE_ENABLED=false e cliente padrão (sse→http).
// O SSE nunca abre; após as falhas o LiveConnection desce para HTTP e a página
// continua funcionando.
test.describe('Fallback SSE → HTTP', () => {
  test('com SSE desligado no servidor, /counter funciona via HTTP', async ({ page, request }) => {
    // Pré-condição: o servidor realmente não expõe o SSE.
    const sse = await request.get('/api/live/sse', { timeout: 5_000 }).catch(() => null)
    expect(sse?.headers()['content-type'] ?? '').not.toContain('text/event-stream')

    const traffic = recordLiveTraffic(page)
    await openCounterAndIncrement(page)

    expect(traffic.has('GET', '/api/live/sse'), 'tentou SSE primeiro').toBe(true)
    expect(traffic.has('POST', '/api/live/sse/send'), 'SSE nunca abriu').toBe(false)
    expect(traffic.has('GET', '/api/live/http/poll'), 'desceu para long-poll').toBe(true)
    expect(traffic.count('POST', '/api/live/http/send')).toBeGreaterThanOrEqual(2)
    expect(traffic.liveSockets).toEqual([])
  })

  test('o login do site vale no Live, e sair vale nas outras abas', async ({ context }) => {
    await assertFollowsSiteLogin(context)
  })
})
