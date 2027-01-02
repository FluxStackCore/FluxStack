// A troca de e-mail avisa o endereço antigo, que pode desfazê-la (#123). O caminho inteiro, nas três formas de guardar, está em
// tests/integration/auth/account-stores.test.ts.
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest'
import './setup'
import { confirmEmail, undoEmail } from '@client/src/pages/entrar/actions'
import { openAction } from '@core/plugins/built-in/rsc/action-context'
import { jobs, MemoryJobStore } from '@core/server/jobs'
import { parseRedirect } from '@core/utils/control-flow'
import { authConfig } from '@config/system/auth.config'
import {
  getAccountLinks,
  getAuthManager,
  getRateLimiter,
  getSessionManager,
  initAuth,
  type InMemoryUserProvider,
} from '@server/auth'
import {
  linkWorks,
  requestEmailVerification,
  resetPassword,
  undoEmailChange,
  verifyEmail,
} from '@server/auth/accountEmails'
import { registerUser } from '@server/auth/accounts'
import { currentUser, login } from '@server/auth/action'
import type { Mailer, MailMessage } from '@server/auth/contracts'
import { reserveEmail } from '@server/auth/emailUndo'
import { passwordMark } from '@server/auth/passwordMark'
import { authRoutes } from '@server/routes/auth.routes'

const service = vi.hoisted(() => ({ mailer: null as Mailer | null }))
vi.mock('@server/auth/mail', async (original) => ({
  ...(await original<typeof import('@server/auth/mail')>()),
  get mailer() {
    return service.mailer
  },
}))

const ana = { name: 'Ana', email: 'ana@exemplo.com', password: 'segredo123' }
const DAY = 86_400_000
let sent: MailMessage[] = []
const accounts = () => getAuthManager().getProvider('users')!
const account = async (email = ana.email) => (await accounts().retrieveByCredentials({ email }))!
const idle = () => vi.waitFor(async () => expect(await jobs.counts()).toMatchObject({ waiting: 0, running: 0 }))
async function token(to: string): Promise<string> {
  await idle()
  return /token=(\S+)/.exec(sent.findLast((message) => message.to === to)?.text ?? '')?.[1] ?? ''
}
/** Outra hora: a cota de pedidos de troca da conta recomeça. */
const freshQuota = () => getRateLimiter().clear('mail|move|1')
/** Troca o e-mail e devolve o código do aviso que foi para o antigo. */
async function move(from: string, to: string): Promise<string> {
  await freshQuota()
  await requestEmailVerification(await account(from), '10.0.0.1', to)
  expect(await verifyEmail(await token(to))).toEqual({ ok: true, email: to })
  return token(from)
}
async function act<T>(cookie: string, run: () => Promise<T>) {
  const action = openAction(new Request('http://app.test/', { headers: { cookie } }), '127.0.0.1')
  const result = await action.run(run).catch((error: unknown) => parseRedirect(error)?.url ?? Promise.reject(error))
  const written = action.setCookies().map((line) => line.split(';')[0])
  return { result, cookie: written.join('; ') }
}
const enter = async (email = ana.email) => (await act('', () => login({ email, password: ana.password }))).cookie
const nameWith = async (cookie: string) =>
  (await act(cookie, async () => (await currentUser())?.toJSON().name ?? null)).result
const form = (fields: Record<string, string>) => {
  const data = new FormData()
  for (const [name, value] of Object.entries(fields)) data.set(name, value)
  return data
}

beforeAll(() => jobs.start())
afterAll(() => jobs.stop(1000))
beforeEach(async () => {
  initAuth()
  jobs.use(new MemoryJobStore())
  sent = []
  service.mailer = (message) => void sent.push(message)
  await accounts().updateAccount?.(await accounts().createUser(ana), { emailVerified: true })
})
afterEach(() => {
  vi.restoreAllMocks()
  vi.useRealTimers()
})

it('o aviso vai para o endereço antigo, sem citar o novo; confirmar o mesmo e-mail não avisa ninguém', async () => {
  await requestEmailVerification(await account(), '10.0.0.1')
  await verifyEmail(await token(ana.email))
  await idle()
  expect(sent).toHaveLength(1)
  await move(ana.email, 'nova@exemplo.com')
  const warning = sent.at(-1)!
  expect(warning).toMatchObject({ to: ana.email, subject: expect.stringContaining('foi trocado') })
  expect(warning.text).toContain('/entrar/desfazer-email?token=')
  expect(warning.text).not.toContain('nova@exemplo.com')
})

it('endereço antigo nunca confirmado: só o aviso, sem link, sem reserva e sem o endereço novo inteiro', async () => {
  await accounts().updateAccount?.(await account(), { emailVerified: false })
  expect(await move(ana.email, 'novissima@provedor.com.br')).toBe('')
  const warning = sent.at(-1)!
  expect(warning).toMatchObject({ to: ana.email, subject: expect.stringContaining('foi trocado') })
  for (const text of [warning.text, warning.html]) {
    expect(text).toContain('n***@p***.br')
    expect(text).not.toMatch(/https?:|href|token|novissima|provedor/)
  }
  // Quem é mesmo dono do endereço pode abrir a conta dele.
  const context = { headers: {}, cookie: {}, setCookie: () => {}, removeCookie: () => {}, ip: '10.0.0.9' }
  expect((await registerUser(ana, context, 'session')).ok).toBe(true)
})

it('a conta foi apagada, e outra recebeu o id dela: o link não vale para a nova', async () => {
  const undo = await move(ana.email, 'nova@exemplo.com')
  const gone = await account('nova@exemplo.com')
  const provider = accounts() as InMemoryUserProvider
  provider.reset()
  await new Promise((resolve) => setTimeout(resolve, 5))
  const caio = await provider.createUser({ ...ana, name: 'Caio', email: 'caio@exemplo.com' })
  expect(caio.getAuthId()).toBe(gone.getAuthId())
  expect(await undoEmailChange(undo)).toEqual({ ok: false, reason: 'invalid' })
  expect((await account('caio@exemplo.com')).getAuthPassword()).toBe(caio.getAuthPassword())
})

it('as outras sessões caem; fica a de quem abriu o link logado na mesma conta, e só ela', async () => {
  const [mine, phone] = [await enter(), await enter()]
  await requestEmailVerification(await account(), '10.0.0.1', 'nova@exemplo.com')
  const confirmed = await act(mine, async () => confirmEmail({}, form({ token: await token('nova@exemplo.com') })))
  expect(confirmed.result).toBe('/entrar/confirmar-email?feito')
  expect(await nameWith(confirmed.cookie)).toBe('Ana')
  expect(await nameWith(phone)).toBeNull()

  // Outra pessoa logada neste navegador continua sendo ela.
  await accounts().createUser({ ...ana, name: 'Bia', email: 'bia@exemplo.com' })
  const bia = await enter('bia@exemplo.com')
  await requestEmailVerification(await account('nova@exemplo.com'), '10.0.0.1', 'outra@exemplo.com')
  const other = await act(bia, async () => confirmEmail({}, form({ token: await token('outra@exemplo.com') })))
  expect(other.cookie).toBe('')
  expect(await nameWith(bia)).toBe('Bia')
})

it('uma sessão aberta antes da 1.26 continua valendo até a senha mudar', async () => {
  const sessions = getSessionManager()
  const id = await sessions.create()
  await sessions.assignTo((await account()).getAuthId(), id, { _password: passwordMark(await account()) })
  const cookie = `fluxstack_session=${id}`
  expect(await nameWith(cookie)).toBe('Ana')
  await accounts().updateAccount?.(await account(), { password: 'nova-senha' })
  expect(await nameWith(cookie)).toBeNull()
})

it('a página do link desfaz e leva a criar a senha nova', async () => {
  const undo = await move(ana.email, 'invasor@exemplo.com')
  expect(await linkWorks('undo', undo)).toBe(true)
  const { result } = await act('', () => undoEmail({}, form({ token: undo })))
  const [page, reset = ''] = String(result).split('?token=')
  expect(page).toBe('/entrar/nova-senha')
  expect(await linkWorks('undo', undo)).toBe(false)
  // A senha que o invasor sabia não vale mais, mesmo antes de a dona escolher a dela.
  expect(await nameWith(await enter())).toBeNull()
  expect(await resetPassword(reset, 'da-dona-123')).toBe(true)
  expect((await account()).toJSON()).toMatchObject({ email: ana.email, emailVerified: true })
})

it('vale por 7 dias, contados da troca', async () => {
  const undo = await move(ana.email, 'nova@exemplo.com')
  vi.useFakeTimers({ now: Date.now() + 7 * DAY - 5000, toFake: ['Date'] })
  expect(await linkWorks('undo', undo)).toBe(true)
  vi.setSystemTime(Date.now() + 10_000)
  expect(await linkWorks('undo', undo)).toBe(false)
  expect(await undoEmailChange(undo)).toEqual({ ok: false, reason: 'invalid' })
})

it('desfazer uma troca anula os avisos das que vieram depois, mas não os das anteriores nem os das futuras', async () => {
  const first = await move(ana.email, 'b@exemplo.com')
  const second = await move('b@exemplo.com', 'c@exemplo.com')
  const third = await move('c@exemplo.com', 'd@exemplo.com')
  // Quem está no meio desfaz primeiro: a dona ainda desfaz depois dele.
  expect((await undoEmailChange(second)).ok).toBe(true)
  expect((await undoEmailChange(third)).ok).toBe(false)
  expect((await undoEmailChange(first)).ok).toBe(true)
  expect(await account()).not.toBeNull()

  await new Promise((resolve) => setTimeout(resolve, 2))
  const later = await move(ana.email, 'nova@exemplo.com')
  expect((await undoEmailChange(later)).ok).toBe(true)
})

it('a dona e o invasor desfazem ao mesmo tempo: fica a conta da dona', async () => {
  for (let round = 0; round < 10; round++) {
    const first = await move(ana.email, `b${round}@exemplo.com`)
    const second = await move(`b${round}@exemplo.com`, `c${round}@exemplo.com`)
    const both = round % 2 ? [first, second] : [second, first]
    await Promise.all(both.map((code) => undoEmailChange(code)))
    expect(await account(), `rodada ${round}`).not.toBeNull()
    await getAccountLinks().flush()
    await getRateLimiter().clear(`mail|undo|${ana.email}`)
  }
}, 30_000)

it('o endereço antigo fica reservado: ninguém se cadastra com ele nem troca para ele', async () => {
  const undo = await move(ana.email, 'invasor@exemplo.com')
  const bia = await accounts().createUser({ ...ana, name: 'Bia', email: 'bia@exemplo.com' })
  await requestEmailVerification(bia, '10.0.0.1', ana.email)
  expect(await verifyEmail(await token(ana.email))).toEqual({ ok: false, reason: 'taken' })
  expect((await undoEmailChange(undo)).ok).toBe(true)
  // De volta, a reserva acaba. E a própria conta pode voltar sozinha para o endereço dela.
  await move(ana.email, 'nova@exemplo.com')
  await move('nova@exemplo.com', ana.email)
  await reserveEmail({ email: 'x@exemplo.com', userId: 99 })
  expect(await verifyEmail('qualquer')).toEqual({ ok: false, reason: 'invalid' })
})

it('teto próprio de avisos: trocar sem parar não enche a caixa do endereço antigo', async () => {
  const { emailsPerHour } = authConfig.rateLimit
  for (let i = 0; i < emailsPerHour + 2; i++) {
    const from = ana.email
    await freshQuota()
    await requestEmailVerification(await account(from), `10.0.1.${i}`, `v${i}@exemplo.com`)
    await verifyEmail(await token(`v${i}@exemplo.com`))
    await idle()
    // De volta sem passar por e-mail, para a próxima volta sair do mesmo endereço.
    await accounts().updateAccount?.(await account(`v${i}@exemplo.com`), { email: from })
  }
  expect(sent.filter(({ to }) => to === ana.email)).toHaveLength(emailsPerHour)
})

it('pela API: confirma mantendo a sessão, e desfaz devolvendo o código da senha nova', async () => {
  const post = async (path: string, body: object, cookie = '') => {
    const response = await authRoutes.handle(
      new Request(`http://app.test/auth/${path}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', cookie },
        body: JSON.stringify(body),
      }),
    )
    const cookies = response.headers.getSetCookie().map((line) => line.split(';')[0])
    return { status: response.status, body: await response.json(), cookie: cookies.join('; ') }
  }
  const mine = await enter()
  await requestEmailVerification(await account(), '10.0.0.1', 'nova@exemplo.com')
  const confirmed = await post('email/verify', { token: await token('nova@exemplo.com') }, mine)
  expect(await nameWith(confirmed.cookie)).toBe('Ana')
  const undo = await token(ana.email)
  const undone = await post('email/undo', { token: undo })
  expect(undone).toMatchObject({ status: 200, body: { success: true } })
  expect((await post('password/reset', { token: undone.body.resetToken, password: 'da-dona-123' })).status).toBe(200)
  expect((await post('email/undo', { token: undo })).status).toBe(400)
})
