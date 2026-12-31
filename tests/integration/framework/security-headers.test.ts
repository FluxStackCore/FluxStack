import { Elysia } from 'elysia'
import { afterEach, expect, it, vi } from 'vitest'

afterEach(() => vi.unstubAllEnvs())

const HSTS = 'strict-transport-security'
const COOP = 'cross-origin-opener-policy'
const FRAME = 'x-frame-options'
const CSP = 'content-security-policy'
const REPORT = 'content-security-policy-report-only'

/** Um servidor ligado com estas variáveis: uma página, respondida antes das rotas, e uma rota da API. */
async function serve(env: Record<string, string> = {}, rule?: HeadersInit) {
  vi.resetModules()
  for (const [name, value] of Object.entries({ NODE_ENV: 'production', TRUST_PROXY: 'false', ...env }))
    vi.stubEnv(name, value)
  const { FluxStackFramework } = await import('@core/framework/server')
  const framework = new FluxStackFramework()
  framework.use({
    name: 'paginas',
    onBeforeRoute: (context) => {
      if (context.path !== '/' && !context.path.startsWith('/swagger')) return
      context.handled = true
      context.response = new Response('<p>olá</p>', { headers: { 'content-type': 'text/html' } })
    },
  })
  if (rule) {
    const { defineProxy } = await import('@core/server/proxy')
    framework.use(defineProxy(({ next }) => next({ headers: rule })))
    await framework.start()
  }
  framework.routes(new Elysia().get('/api/oi', () => ({ oi: 1 })))
  const get =
    (path: string) =>
    (address: string, headers: Record<string, string> = {}) =>
      framework.getApp().handle(new Request(address + path, { headers }))
  const each = ['/', '/api/oi', '/api/nada', '/swagger'].map(get)
  const ask = async (address: string, headers: Record<string, string> = {}) => {
    const answers = await Promise.all(each.slice(0, 3).map((send) => send(address, headers)))
    expect(answers.map(({ status }) => status)).toEqual([200, 200, 404])
    return (name: string) => [...new Set(answers.map((answer) => answer.headers.get(name)))]
  }
  return Object.assign(ask, { each })
}

/** [página, API, 404 da API, documentação] */
async function policies(name: string, ...args: Parameters<typeof serve>) {
  const ask = await serve(...args)
  return Promise.all(ask.each.map(async (get) => (await get('http://site.com')).headers.get(name)))
}

const POLICY = "default-src 'self'; script-src 'self'; img-src https://cdn.site.com"

it('CSP: desligada por padrão, e nunca em desenvolvimento', async () => {
  expect(await policies(CSP)).toEqual([null, null, null, null])
  expect(await policies(REPORT, { SECURITY_CSP_REPORT_ONLY: 'true' })).toEqual([null, null, null, null])
  expect(await policies(CSP, { NODE_ENV: 'development', SECURITY_CSP: 'padrao' })).toEqual([null, null, null, null])
})

it('CSP: `padrao` é a do modo do projeto, e só nas páginas', async () => {
  const [page, api, missing, docs] = await policies(CSP, { SECURITY_CSP: 'padrao' })
  expect(page).toContain("script-src 'self' 'unsafe-inline';")
  expect(page).not.toContain('unsafe-eval')
  expect([api, missing]).toEqual([null, null])
  expect(docs).toBe(page) // a tela do Swagger vem do próprio servidor
  const [spa] = await policies(CSP, { SECURITY_CSP: 'padrao', RSC_ENABLED: 'false' })
  expect(spa).toContain("script-src 'self';")
})

it('CSP: outro texto vai como está, e pode só avisar', async () => {
  expect(await policies(CSP, { SECURITY_CSP: POLICY })).toEqual([POLICY, null, null, POLICY])
  const test = { SECURITY_CSP: POLICY, SECURITY_CSP_REPORT_ONLY: 'true' }
  expect(await policies(REPORT, test)).toEqual([POLICY, null, null, POLICY])
  expect(await policies(CSP, test)).toEqual([null, null, null, null])
})

it('CSP: a de uma regra do projeto ganha', async () => {
  const own = "default-src 'none'"
  const [page] = await policies(CSP, { SECURITY_CSP: 'padrao' }, { 'Content-Security-Policy': own })
  expect(page).toBe(own)
})

it('CSP: o que o navegador ignoraria calado não deixa o servidor ligar', async () => {
  for (const wrong of ['true', 'default', 'padrão', "default-src 'self'\nx: 1"]) {
    await expect(serve({ SECURITY_CSP: wrong }), wrong).rejects.toThrow(/SECURITY_CSP/)
  }
})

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
