// Tela de erro do desenvolvimento.
import { expect, it } from 'vitest'
import { devErrorPage } from '@core/plugins/built-in/rsc/dev-error'

it('mostra a mensagem sem cores de terminal nem HTML do código', async () => {
  const error = new Error('\u001b[31mfalta fechar <h1>\u001b[0m em nova.tsx')
  const response = devErrorPage(error)
  expect(response.status).toBe(500)
  const html = await response.text()
  expect(html).toContain('falta fechar &lt;h1> em nova.tsx')
  expect(html).not.toContain('\u001b')
})
