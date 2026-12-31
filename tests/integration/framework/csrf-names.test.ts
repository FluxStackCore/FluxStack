// CSRF_HEADER_NAME e CSRF_COOKIE_NAME mudados: o navegador manda sempre `X-CSRF-Token`, e o plugin confere o outro nome.
import { afterAll, beforeAll, expect, it, vi } from 'vitest'
import type { FluxStackFramework } from '@core/framework/server'

let framework: FluxStackFramework
beforeAll(async () => {
  vi.stubEnv('CSRF_HEADER_NAME', 'X-Meu-Token')
  vi.stubEnv('CSRF_COOKIE_NAME', 'MEU')
  const { FluxStackFramework } = await import('@core/framework/server')
  const { csrfProtectionPlugin } = await import('@fluxstack/plugin-csrf-protection')
  framework = new FluxStackFramework().use(csrfProtectionPlugin)
  await framework.start()
})
afterAll(async () => {
  await framework.stop()
  vi.unstubAllEnvs()
})

const token = 'a'.repeat(64)
const post = async (headers: Record<string, string>) => {
  const request = new Request('http://localhost/api/nada', {
    method: 'POST',
    headers: { cookie: `MEU=${token}`, ...headers },
  })
  return (await framework.getApp().handle(request)).status
}

it.each([
  ['o nome do navegador', { 'X-CSRF-Token': token }, 404],
  ['o nome escolhido', { 'X-Meu-Token': token }, 404],
  ['nenhum', {}, 400],
  ['token de outra pessoa', { 'X-CSRF-Token': 'b'.repeat(64) }, 400],
])('%s', async (_name, headers, status) => {
  expect(await post(headers as Record<string, string>)).toBe(status)
})
