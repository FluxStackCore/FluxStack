import { test, expect } from '@playwright/test'
import { E2E_SERVERS } from '../../../playwright.config'

// Pelo Elysia de verdade: nada no caminho pode juntar a resposta.
for (const path of ['/lento', '/lento.rsc']) {
  test(`${path}: o começo chega antes da parte lenta`, async () => {
    const response = await fetch(`http://localhost:${E2E_SERVERS.rsc.port}${path}`)
    const reader = response.body!.pipeThrough(new TextDecoderStream()).getReader()
    let text = ''
    let fastAt = 0
    for (let next = await reader.read(); !next.done; next = await reader.read()) {
      text += next.value
      if (!fastAt && text.includes('parte rápida')) {
        fastAt = performance.now()
        expect(text).not.toContain('parte lenta pronta')
      }
    }
    expect(text).toContain('parte lenta pronta')
    // A parte lenta leva 1500 ms (tests/fixtures/pages/lento.tsx).
    expect(performance.now() - fastAt).toBeGreaterThan(1000)
  })
}
