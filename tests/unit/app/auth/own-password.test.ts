// Trocar a senha estando logado, em /conta e pela API (#123).
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import './setup'
import { changeEmail, changePassword } from '@client/src/pages/conta/actions'
import { openAction } from '@core/plugins/built-in/rsc/action-context'
import { setLiveServer } from '@core/server/live/live-server'
import { jobs, MemoryJobStore } from '@core/server/jobs'
import { serverLog } from '@core/utils/server-log'
import { LiveComponent } from '@core/types/types'
import { authConfig } from '@config/system/auth.config'
import { getAuthManager, initAuth } from '@server/auth'
import { requestPasswordReset, resetPassword } from '@server/auth/accountEmails'
import { currentUser, login } from '@server/auth/action'
import type { Mailer, MailMessage } from '@server/auth/contracts'
import { SessionLiveAuth } from '@server/auth/live'
import { authRoutes } from '@server/routes/auth.routes'
import type { LiveConnection } from '@fluxstack/live/client'
import type { LiveServer } from '@fluxstack/live'
import { connectLive, startLiveServer, until, type MemoryNet } from '../../../utils/live-server'

const service = vi.hoisted(() => ({ mailer: null as Mailer | null }))
vi.mock('@server/auth/mail', async (original) => ({
  ...(await original<typeof import('@server/auth/mail')>()),
  get mailer() {
    return service.mailer
  },
}))

class Notes extends LiveComponent<object> {
  static override componentName = 'NotesOwnPassword'
  static override publicActions = [] as const
  static defaultState = {}
}

const ana = { name: 'Ana', email: 'ana@exemplo.com', password: 'segredo123' }
let sent: MailMessage[] = []
const accounts = () => getAuthManager().getProvider('users')!

async function act<T>(cookie: string, run: () => Promise<T>) {
  const action = openAction(new Request('http://app.test/conta', { headers: { cookie } }), '127.0.0.1')
  const result = await action.run(run)
  const written = action.setCookies().map((line) => line.split(';')[0])
  return { result, cookie: written.join('; ') }
}
const enter = async (password = ana.password) => (await act('', () => login({ ...ana, password }))).cookie
const nameWith = async (cookie: string) => (await act(cookie, currentUser)).result?.toJSON().name
const form = (fields: Record<string, string>) => {
  const data = new FormData()
  for (const [name, value] of Object.entries(fields)) data.set(name, value)
  return data
}
const change = (cookie: string, current: string, password = 'nova-senha', repeated = password) =>
  act(cookie, () => changePassword({}, form({ current, password, repeated })))

beforeAll(() => jobs.start())
afterAll(() => jobs.stop(1000))
beforeEach(async () => {
  initAuth()
  jobs.use(new MemoryJobStore()) // sem o que o teste anterior deixou na fila
  sent = []
  service.mailer = (message) => void sent.push(message)
  await accounts().createUser(ana)
})
afterEach(() => vi.restoreAllMocks())

describe('na tela', () => {
  it('derruba as outras sessões e mantém a da pessoa, com outro cookie', async () => {
    const [mine, phone] = [await enter(), await enter()]
    const { result, cookie } = await change(mine, ana.password)
    expect(result.notice).toContain('Senha trocada')
    expect(await nameWith(cookie)).toBe('Ana')
    expect(await nameWith(phone)).toBeUndefined()
    // Uma cópia roubada do cookie de antes também cai.
    expect(await nameWith(mine)).toBeUndefined()
    expect((await act('', () => login({ ...ana, password: 'nova-senha' }))).result.ok).toBe(true)
    expect((await act('', () => login(ana))).result.ok).toBe(false)
  })

  it('pede a senha atual, e confere a nova antes de tudo', async () => {
    const mine = await enter()
    expect((await change(mine, 'errada123')).result.error).toBe('Senha incorreta.')
    expect((await change(mine, ana.password, 'nova-senha', 'nova-senhA')).result.error).toContain('não são iguais')
    expect((await change(mine, ana.password, 'curta')).result.error).toContain('6 a 72')
    expect(await nameWith(mine)).toBe('Ana')
    expect(sent).toEqual([])
  })

  it('sem login, vai para /entrar', async () => {
    await expect(change('', ana.password)).rejects.toMatchObject({ digest: expect.stringContaining('/entrar') })
  })

  it('o limite na senha atual vale para tentativas juntas, e é o mesmo da troca de e-mail', async () => {
    const mine = await enter()
    const results = await Promise.all(Array.from({ length: 8 }, (_, i) => change(mine, `errada${i}`)))
    expect(results.filter(({ result }) => result.error?.includes('Muitas tentativas'))).toHaveLength(3)
    expect((await change(mine, ana.password)).result.error).toContain('Muitas tentativas')
    const other = form({ email: 'nova@exemplo.com', password: ana.password })
    expect((await act(mine, () => changeEmail({}, other))).result.error).toContain('Muitas tentativas')
  })

  it('um link de "esqueci a senha" usado enquanto a senha atual é conferida: vale a do link', async () => {
    const mine = await enter()
    await requestPasswordReset(ana.email, '127.0.0.1')
    await vi.waitFor(() => expect(sent).toHaveLength(1))
    const token = /token=(\S+)/.exec(sent[0]!.text)![1]!
    const validate = accounts().validateCredentials.bind(accounts())
    vi.spyOn(accounts(), 'validateCredentials').mockImplementationOnce(async (user, credentials) => {
      const valid = await validate(user, credentials)
      expect(await resetPassword(token, 'a-do-link')).toBe(true)
      return valid
    })
    expect((await change(mine, ana.password)).result.error).toBe('Senha incorreta.')
    expect((await act('', () => login({ ...ana, password: 'a-do-link' }))).result.ok).toBe(true)
  })
})

describe('pela API', () => {
  const post = async (path: string, body: object, headers: Record<string, string>) => {
    const init = {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...headers },
      body: JSON.stringify(body),
    }
    const response = await authRoutes.handle(new Request(`http://app.test/auth/${path}`, init))
    return { status: response.status, body: await response.json(), headers: response.headers }
  }
  const body = { current: ana.password, password: 'nova-senha' }

  it('com cookie: a sessão continua no cookie novo; sem login, senha errada e senha curta têm cada um o seu erro', async () => {
    const cookie = await enter()
    expect((await post('password/change', body, {})).status).toBe(401)
    expect(await post('password/change', { ...body, current: 'errada' }, { cookie })).toMatchObject({
      status: 403,
      body: { success: false, error: 'WrongPassword' },
    })
    expect((await post('password/change', { ...body, password: 'x' }, { cookie })).status).toBe(422)
    const changed = await post('password/change', body, { cookie })
    expect(changed).toMatchObject({ status: 200, body: { success: true } })
    expect(
      await nameWith(
        changed.headers
          .getSetCookie()
          .map((line) => line.split(';')[0])
          .join('; '),
      ),
    ).toBe('Ana')
    expect(await nameWith(cookie)).toBeUndefined()
  })

  it('muitas tentativas: 429 com Retry-After', async () => {
    const cookie = await enter()
    for (let i = 0; i < 5; i++) await post('password/change', { ...body, current: 'errada' }, { cookie })
    const { status, headers } = await post('password/change', body, { cookie })
    expect(status).toBe(429)
    expect(Number(headers.get('retry-after'))).toBeGreaterThan(0)
  })

  it('com o guard `token`: devolve um token novo, e os de antes não valem mais', async () => {
    const manager = getAuthManager()
    const defaults = manager.getConfig().defaults
    const original = defaults.guard
    defaults.guard = 'token'
    try {
      const { token } = (await post('login', ana, {})).body
      const changed = await post('password/change', body, { authorization: `Bearer ${token}` })
      expect(changed.status).toBe(200)
      const me = async (bearer: string) =>
        (
          await authRoutes.handle(
            new Request('http://app.test/auth/me', { headers: { authorization: `Bearer ${bearer}` } }),
          )
        ).status
      expect(await me(changed.body.token)).toBe(200)
      expect(await me(token)).toBe(401)
    } finally {
      defaults.guard = original
    }
  })
})

describe('aviso por e-mail', () => {
  it('sai na troca em /conta e na troca pelo link, sem código nenhum', async () => {
    await change(await enter(), ana.password)
    await vi.waitFor(() => expect(sent).toHaveLength(1))
    expect(sent[0]).toMatchObject({ to: ana.email, subject: expect.stringContaining('foi trocada') })
    expect(sent[0]!.text).toContain('/entrar/esqueci')
    expect(sent[0]!.text).not.toContain('token=')

    await requestPasswordReset(ana.email, '127.0.0.1')
    await vi.waitFor(() => expect(sent).toHaveLength(2))
    await resetPassword(/token=(\S+)/.exec(sent[1]!.text)![1]!, 'outra-senha')
    await vi.waitFor(() => expect(sent).toHaveLength(3))
    expect(sent[2]!.subject).toContain('foi trocada')
  })

  it('sem `mailer`, ou com a fila fora do ar, a senha é trocada do mesmo jeito', async () => {
    service.mailer = null
    const enqueue = vi.spyOn(serverLog, 'info').mockImplementation(() => {})
    expect((await change(await enter(), ana.password)).result.notice).toBeTruthy()
    expect(enqueue).not.toHaveBeenCalled()

    service.mailer = (message) => void sent.push(message)
    const error = vi.spyOn(serverLog, 'error').mockImplementation(() => {})
    const store = vi.spyOn(JSON, 'stringify').mockImplementation(() => {
      throw new Error('fila fora do ar')
    })
    const result = await change(await enter('nova-senha'), 'nova-senha', 'mais-uma').finally(() => store.mockRestore())
    expect(result.result.notice).toBeTruthy()
    expect(error.mock.calls.join()).toContain('fila fora do ar')
  })

  it('trocar sem parar não enche a caixa', async () => {
    const { emailsPerHour } = authConfig.rateLimit
    let cookie = await enter()
    let current = ana.password
    for (let i = 0; i < emailsPerHour + 2; i++) {
      const next = `senha-numero-${i}`
      ;({ cookie } = await change(cookie, current, next))
      current = next
    }
    expect((await act('', () => login({ ...ana, password: current }))).result.ok).toBe(true)
    await vi.waitFor(async () => expect(await jobs.counts()).toMatchObject({ waiting: 0, running: 0 }))
    expect(sent).toHaveLength(emailsPerHour)
  })
})

describe('telas Live abertas', () => {
  let net: MemoryNet
  let server: LiveServer
  let auth: SessionLiveAuth
  const open: LiveConnection[] = []
  beforeEach(async () => {
    vi.spyOn(console, 'log').mockImplementation(() => {})
    if (!server) {
      ;({ net, server } = await startLiveServer([Notes], []))
      setLiveServer(server)
    }
    auth = new SessionLiveAuth()
    server.useAuth(auth)
  })
  afterEach(() => {
    auth.stop()
    for (const connection of open.splice(0)) connection.destroy()
  })
  const ticket = async (cookie: string) => {
    const response = await authRoutes.handle(new Request('http://app.test/auth/live-ticket', { headers: { cookie } }))
    return { ticket: ((await response.json()) as { ticket: string | null }).ticket }
  }
  const tab = async (cookie: string) => {
    const connection = await connectLive(net)
    open.push(connection)
    await connection.authenticate(await ticket(cookie))
    return { connection, name: () => connection.state.auth.session?.name ?? null }
  }

  it('o outro aparelho sai na hora, e a aba de quem trocou volta com o cookie novo', async () => {
    const mine = await enter()
    const [here, phone] = [await tab(mine), await tab(await enter())]
    expect([here.name(), phone.name()]).toEqual(['Ana', 'Ana'])
    const { cookie } = await change(mine, ana.password)
    await until(() => phone.name() === null, 'o outro aparelho sair')
    // O que a página faz quando a marca de login muda: LiveConnection.tsx.
    await here.connection.authenticate(await ticket(cookie))
    expect(here.name()).toBe('Ana')
  })
})
