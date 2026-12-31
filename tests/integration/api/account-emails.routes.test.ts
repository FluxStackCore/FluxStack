// As rotas de "esqueci a senha", confirmação de e-mail e cadastro fechado (#123): o que a SPA e o app de celular usam.
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest'
import '../../unit/app/auth/setup'
import { appConfig } from '@config/system/app.config'
import { authConfig } from '@config/system/auth.config'
import { jobs } from '@core/server/jobs'
import { serverLog } from '@core/utils/server-log'
import { initAuth } from '@server/auth'
import { apiRoutes } from '@server/routes'

const ana = { name: 'Ana', email: 'ana@exemplo.com', password: 'segredo123' }
const post = async (path: string, body: object = {}, headers: Record<string, string> = {}) => {
  const response = await apiRoutes.handle(
    new Request(`http://localhost/api/auth/${path}`, {
      method: 'POST',
      // Quem pede escolhe este nome, e ele não pode ir parar no link.
      headers: { 'content-type': 'application/json', host: 'invasor.com', ...headers },
      body: JSON.stringify(body),
    }),
  )
  return { status: response.status, body: await response.json(), headers: response.headers }
}

const lines: string[] = []
/** O link que saiu no terminal: aqui não há `mailer`. */
async function link(page: string): Promise<string> {
  await vi.waitFor(() => expect(lines.join('\n')).toContain(page))
  const [url = ''] = /http\S+token=\S+/.exec(lines.join('\n')) ?? []
  expect(url).toContain(`http://localhost:3000${page}`)
  lines.length = 0
  return url.split('token=')[1] ?? ''
}

const env = appConfig.env
beforeAll(() => jobs.start())
afterAll(() => jobs.stop(1000))
beforeEach(() => {
  initAuth()
  lines.length = 0
  vi.spyOn(serverLog, 'info').mockImplementation((line) => void lines.push(line))
})
afterEach(() => {
  vi.restoreAllMocks()
  Object.assign(appConfig, { env })
  Object.assign(authConfig.accounts, { registration: 'open' })
})

it('esqueci a senha: a mesma resposta com e sem conta, e o código troca a senha uma vez', async () => {
  await post('register', ana)
  const [known, unknown] = [
    await post('password/forgot', { email: ana.email }),
    await post('password/forgot', { email: 'ninguem@exemplo.com' }),
  ]
  expect(known).toMatchObject({ status: 200, body: { success: true } })
  expect(unknown.body).toEqual(known.body)
  const token = await link('/entrar/nova-senha')
  expect(await post('password/reset', { token, password: 'curta' })).toMatchObject({ status: 422 })
  expect(await post('password/reset', { token, password: 'nova-senha' })).toMatchObject({ status: 200 })
  expect(await post('password/reset', { token, password: 'nova-senha' })).toMatchObject({
    status: 400,
    body: { success: false, error: 'InvalidLink' },
  })
  expect((await post('login', { ...ana, password: 'nova-senha' })).status).toBe(200)
})

it('confirmar o e-mail: quem está logado pede, e o código confirma', async () => {
  const cookie = (await post('register', ana)).headers.get('set-cookie')!.split(';')[0]!
  expect((await post('email/verification')).status).toBe(401)
  expect((await post('email/verification', {}, { cookie })).status).toBe(200)
  const token = await link('/entrar/confirmar-email')
  expect((await post('email/verify', { token })).status).toBe(200)
  expect((await post('login', ana)).body.user).toMatchObject({ emailVerified: true })
  expect((await post('email/verify', { token })).status).toBe(400)
})

it('em produção sem `mailer`: 503, e o motivo só no log', async () => {
  const error = vi.spyOn(serverLog, 'error').mockImplementation(() => {})
  Object.assign(appConfig, { env: 'production' })
  const answer = await post('password/forgot', { email: ana.email })
  expect(answer).toMatchObject({ status: 503, body: { success: false, error: 'MailUnavailable' } })
  expect(JSON.stringify(answer.body)).not.toContain('mailer')
  expect(error.mock.calls.join()).toContain('mailer')
})

it('muitos pedidos: 429 com Retry-After', async () => {
  for (let i = 0; i < authConfig.rateLimit.emailsPerHour * 10; i++)
    await post('password/forgot', { email: `x${i}@x.com` })
  const { status, headers } = await post('password/forgot', { email: 'x@exemplo.com' })
  expect(status).toBe(429)
  expect(Number(headers.get('retry-after'))).toBeGreaterThan(0)
})

it('cadastro fechado: 403', async () => {
  Object.assign(authConfig.accounts, { registration: 'closed' })
  expect(await post('register', ana)).toMatchObject({ status: 403, body: { error: 'RegistrationClosed' } })
})
