import { afterEach, describe, expect, it, vi } from 'vitest'
import { CsrfService } from '@fluxstack/plugin-csrf-protection/server'
import type * as CsrfCookie from '@core/utils/csrf-cookie'
import type * as Serve from '@core/plugins/built-in/rsc/serve'
import type * as Gate from '@core/plugins/built-in/rsc/action-gate'
import { MemoryPageStore } from '@core/plugins/built-in/rsc/cache'

/** A configuração é lida ao carregar: cada caso carrega de novo, com o seu ambiente. */
async function load(env: Record<string, string> = {}) {
  vi.resetModules()
  for (const [name, value] of Object.entries(env)) vi.stubEnv(name, value)
  const { newCsrfCookie }: typeof CsrfCookie = await import('@core/utils/csrf-cookie')
  const { servePage }: typeof Serve = await import('@core/plugins/built-in/rsc/serve')
  const { serveAction }: typeof Gate = await import('@core/plugins/built-in/rsc/action-gate')
  return { newCsrfCookie, servePage, serveAction }
}

const visit = (headers: Record<string, string> = {}, url = 'http://app.com/') => new Request(url, { headers })
const https = { 'x-forwarded-proto': 'https' }
const useTokens = (secret?: string) => {
  const service = new CsrfService({ tokenLength: 32, ...(secret && { secret }) })
  vi.stubGlobal('csrfService', service)
  return service
}

afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

describe('cookie do CSRF', () => {
  it('Secure segue o HTTPS da visita, e o header do proxy só conta com TRUST_PROXY', async () => {
    const plain = await load()
    expect(plain.newCsrfCookie(visit())).toMatch(/^XSRF-TOKEN=[0-9a-f]{64}; Path=\/; SameSite=strict$/)
    expect(plain.newCsrfCookie(visit({}, 'https://app.com/'))).toMatch(/; Secure$/)
    expect(plain.newCsrfCookie(visit(https))).not.toContain('Secure')

    const { newCsrfCookie } = await load({ TRUST_PROXY: 'true' })
    expect(newCsrfCookie(visit(https))).toMatch(/; Secure$/)
    expect(newCsrfCookie(visit())).not.toContain('Secure')
  })

  it('CSRF_SECURE, CSRF_SAME_SITE, CSRF_PATH, CSRF_COOKIE_NAME e CSRF_ENABLED valem', async () => {
    const env = { CSRF_SECURE: 'true', CSRF_SAME_SITE: 'lax', CSRF_PATH: '/app', CSRF_COOKIE_NAME: 'MEU' }
    const { newCsrfCookie } = await load(env)
    expect(newCsrfCookie(visit())).toMatch(/^MEU=\w+; Path=\/app; SameSite=lax; Secure$/)
    expect(newCsrfCookie(visit({ cookie: 'a=1; MEU=abc' }))).toBeNull()

    expect((await load({ CSRF_SECURE: 'false' })).newCsrfCookie(visit({}, 'https://app.com/'))).not.toContain('Secure')
    expect((await load({ CSRF_ENABLED: 'false' })).newCsrfCookie(visit())).toBeNull()
  })

  it('assinado: a página emite um token que o plugin aceita e troca o que não vale mais', async () => {
    const service = useTokens('segredo')
    const { newCsrfCookie } = await load()
    const token = newCsrfCookie(visit())?.match(/^XSRF-TOKEN=([^;]+)/)?.[1] ?? ''
    expect(service.validateToken(token, token)).toBe(true)
    expect(newCsrfCookie(visit({ cookie: `XSRF-TOKEN=${token}` }))).toBeNull()
    expect(newCsrfCookie(visit({ cookie: `XSRF-TOKEN=${'a'.repeat(64)}` }))).not.toBeNull()
  })
})

describe('páginas e ações usam o mesmo cookie', () => {
  const page =
    (status = 200) =>
    async () =>
      new Response('<html></html>', { status, headers: { 'content-type': 'text/html' } })
  const options = () => ({
    store: new MemoryPageStore(),
    cacheEnabled: true,
    ttl: 60,
    swr: 60,
    browserMaxAge: 0,
    maxEntryBytes: 1_000_000,
    sessionCookie: 'fluxstack_session',
  })

  it.each([
    // Só a página igual para todos, para um anônimo, pode voltar pelo cache do navegador.
    ['em cache', {}, 200, 'private, no-cache'],
    ['de quem entrou', { cookie: 'fluxstack_session=1' }, 200, 'private, no-store'],
    ['404', {}, 404, 'private, no-store'],
  ])('página %s', async (_name, headers: Record<string, string>, status, control) => {
    const { servePage } = await load({ TRUST_PROXY: 'true' })
    const response = await servePage(visit({ ...https, ...headers }), page(status), options())
    expect(response.status).toBe(status)
    expect(response.headers.getSetCookie()).toEqual([expect.stringMatching(/^XSRF-TOKEN=\w+; .*Secure$/)])
    expect(response.headers.get('cache-control')).toBe(control)
  })

  it('navegação .rsc não recebe cookie', async () => {
    const { servePage } = await load()
    const response = await servePage(visit({}, 'http://app.com/index.rsc'), page(), options())
    expect(response.headers.getSetCookie()).toEqual([])
  })

  it('formulário sem JavaScript recebe junto com os cookies da ação', async () => {
    const { serveAction } = await load()
    const request = new Request('http://app.com/', {
      method: 'POST',
      body: new FormData(),
      headers: { origin: 'http://app.com', host: 'app.com' },
    })
    const run = async () => new Response('ok', { headers: { 'set-cookie': 'tema=escuro' } })
    const response = await serveAction(request, run, { maxBodyBytes: 1000, allowedOrigins: [], trustProxy: false })
    expect(response.headers.getSetCookie()).toEqual(['tema=escuro', expect.stringContaining('XSRF-TOKEN=')])
  })
})
