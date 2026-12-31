import { Elysia } from 'elysia'
import { afterEach, expect, it, vi } from 'vitest'

afterEach(() => vi.unstubAllEnvs())

const HSTS = 'strict-transport-security'
const COOP = 'cross-origin-opener-policy'
const FRAME = 'x-frame-options'

/** Um servidor ligado com estas variáveis: uma página, respondida antes das rotas, e uma rota da API. */
async function serve(env: Record<string, string> = {}) {
  vi.resetModules()
  for (const [name, value] of Object.entries({ NODE_ENV: 'production', TRUST_PROXY: 'false', ...env }))
    vi.stubEnv(name, value)
  const { FluxStackFramework } = await import('@core/framework/server')
  const framework = new FluxStackFramework()
  framework.use({
    name: 'paginas',
    onBeforeRoute: (context) => {
      if (context.path !== '/') return
      context.handled = true
      context.response = new Response('<p>olá</p>', { headers: { 'content-type': 'text/html' } })
    },
  })
  framework.routes(new Elysia().get('/api/oi', () => ({ oi: 1 })))
  return async (address: string, headers: Record<string, string> = {}) => {
    const answers = await Promise.all(
      ['/', '/api/oi', '/api/nada'].map((path) => framework.getApp().handle(new Request(address + path, { headers }))),
    )
    expect(answers.map(({ status }) => status)).toEqual([200, 200, 404])
    return (name: string) => [...new Set(answers.map((answer) => answer.headers.get(name)))]
  }
}

it('produção: HSTS só por HTTPS, COOP sempre, na página, na API e no erro', async () => {
  const ask = await serve()
  const secure = await ask('https://site.com')
  expect(secure(HSTS)).toEqual(['max-age=15552000'])
  expect(secure(COOP)).toEqual(['same-origin-allow-popups'])
  expect(secure(FRAME)).toEqual(['DENY'])
  const plain = await ask('http://site.com')
  expect(plain(HSTS)).toEqual([null])
  expect(plain(COOP)).toEqual(['same-origin-allow-popups'])
})

it('atrás de um proxy, o HTTPS dele só conta com TRUST_PROXY', async () => {
  const forwarded = { 'x-forwarded-proto': 'https' }
  expect((await (await serve())('http://app', forwarded))(HSTS)).toEqual([null])
  const trusted = await serve({ TRUST_PROXY: 'true' })
  expect((await trusted('http://app', forwarded))(HSTS)).toEqual(['max-age=15552000'])
  expect((await trusted('http://app', { 'x-forwarded-proto': 'http' }))(HSTS)).toEqual([null])
})

it('cada um muda ou desliga pela configuração', async () => {
  const off = await (await serve({ SECURITY_HSTS_MAX_AGE: '0', SECURITY_COOP: 'off', SECURITY_FRAME_OPTIONS: 'off' }))(
    'https://site.com',
  )
  expect([off(HSTS), off(COOP), off(FRAME)]).toEqual([[null], [null], [null]])
  const own = await (
    await serve({ SECURITY_HSTS_MAX_AGE: '60', SECURITY_COOP: 'same-origin', SECURITY_FRAME_OPTIONS: 'SAMEORIGIN' })
  )('https://site.com')
  expect([own(HSTS), own(COOP), own(FRAME)]).toEqual([['max-age=60'], ['same-origin'], ['SAMEORIGIN']])
})

it('em desenvolvimento, nada muda', async () => {
  const dev = await (await serve({ NODE_ENV: 'development' }))('https://localhost:3000')
  expect([dev(HSTS), dev(COOP), dev(FRAME)]).toEqual([[null], [null], ['DENY']])
})
