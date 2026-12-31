// "Esqueci a senha", confirmação de e-mail e cadastro fechado (#123).
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import './setup'
import { appConfig } from '@config/system/app.config'
import { authConfig } from '@config/system/auth.config'
import { jobs, MemoryJobStore } from '@core/server/jobs'
import { serverLog } from '@core/utils/server-log'
import { getAccountLinks, getAuthManager, getRateLimiter, initAuth } from '@server/auth'
import {
  linkWorks,
  requestEmailVerification,
  requestPasswordReset,
  resetPassword,
  verifyEmail,
} from '@server/auth/accountEmails'
import { attemptLogin, registerUser } from '@server/auth/accounts'
import type { Authenticatable, Mailer, MailMessage } from '@server/auth/contracts'
import type { InMemoryUserProvider } from '@server/auth/providers/InMemoryProvider'

const service = vi.hoisted(() => ({ mailer: null as Mailer | null }))
vi.mock('@server/auth/mail', async (original) => ({
  ...(await original<typeof import('@server/auth/mail')>()),
  get mailer() {
    return service.mailer
  },
}))

const IP = '10.0.0.1'
const ana = { name: 'Ana', email: 'ana@exemplo.com', password: 'segredo123' }
const context = () => ({ headers: {}, cookie: {}, setCookie: () => {}, removeCookie: () => {}, ip: IP })
const accounts = () => getAuthManager().getProvider('users') as InMemoryUserProvider
const account = async (email = ana.email) => (await accounts().retrieveByCredentials({ email }))!
const enters = async (password: string, email = ana.email) =>
  (await attemptLogin({ email, password }, context(), 'session')).ok

let sent: MailMessage[] = []
/** Faz o servidor olhar a fila já. */
const wake = jobs.define({ name: 'acorda', run: () => {} })
const tokenOf = ({ text }: MailMessage) => /token=(\S+)/.exec(text)?.[1] ?? ''
const initial = { env: appConfig.env, url: appConfig.url }
const site = (values: Partial<typeof initial>) => Object.assign(appConfig, values)

/** Espera a fila mandar `count` mensagens e devolve a última. */
async function mail(count = 1): Promise<MailMessage & { url: URL; token: string }> {
  await vi.waitFor(() => expect(sent.length).toBeGreaterThanOrEqual(count))
  const message = sent.at(-1)!
  const url = new URL(/https?:\/\/\S+/.exec(message.text)![0])
  return { ...message, url, token: url.searchParams.get('token')! }
}
/** Dá tempo de a fila rodar o que houver. */
const idle = () => vi.waitFor(async () => expect(await jobs.counts()).toMatchObject({ waiting: 0, running: 0 }))
async function resetLink(email = ana.email) {
  const before = sent.length
  expect(await requestPasswordReset(email, IP)).toEqual({ ok: true })
  return mail(before + 1)
}

beforeAll(() => jobs.start())
afterAll(() => jobs.stop(1000))
beforeEach(async () => {
  initAuth()
  jobs.use(new MemoryJobStore()) // sem o que o teste anterior deixou na fila
  sent = []
  service.mailer = (message) => void sent.push(message)
  site({ url: 'https://meusite.com/' })
  await accounts().createUser(ana)
})
afterEach(() => {
  site(initial)
  vi.restoreAllMocks()
})

describe('esqueci a senha', () => {
  it('do pedido à senha trocada, com o e-mail confirmado de quebra', async () => {
    const { to, url, html, token } = await resetLink('  ANA@exemplo.com ')
    expect(to).toBe(ana.email)
    expect(url.pathname).toBe('/entrar/nova-senha')
    expect(html).toContain(token)
    expect(await linkWorks('reset', token)).toBe(true)
    expect(await resetPassword(token, 'nova-senha')).toBe(true)
    expect(await enters('nova-senha')).toBe(true)
    expect(await enters(ana.password)).toBe(false)
    expect((await account()).isEmailVerified?.()).toBe(true)
  })

  it('quem estava na conta sai', async () => {
    let cookie = ''
    const entered = getAuthManager().freshGuard('session', {
      ...context(),
      setCookie: (name, value) => void (name === 'fluxstack_session' && (cookie = value)),
    })
    await entered.login(await account())
    const person = () =>
      getAuthManager()
        .freshGuard('session', { ...context(), cookie: { fluxstack_session: { value: cookie, set: () => {} } } })
        .user()
    expect(await person()).not.toBeNull()
    await resetPassword((await resetLink()).token, 'nova-senha')
    expect(await person()).toBeNull()
  })

  it('responde igual sem conta, e nada é enviado; a conta só é olhada depois da resposta', async () => {
    const look = vi.spyOn(accounts(), 'retrieveByCredentials')
    const answers = [await requestPasswordReset('ninguem@exemplo.com', IP), await requestPasswordReset(ana.email, IP)]
    expect(answers).toEqual([{ ok: true }, { ok: true }])
    expect(look).not.toHaveBeenCalled()
    await idle()
    expect(look).toHaveBeenCalledTimes(2)
    expect(sent.map(({ to }) => to)).toEqual([ana.email])
  })

  it('o código não vai para a fila nem fica guardado: só o hash dele', async () => {
    const enqueue = vi.spyOn(JSON, 'stringify')
    const store = vi.spyOn(getAccountLinks(), 'set')
    const { token } = await resetLink()
    expect(store).toHaveBeenCalledTimes(1)
    const seen = JSON.stringify([...enqueue.mock.results.map(({ value }) => value), ...store.mock.calls])
    expect(seen).toContain(ana.email)
    expect(seen).not.toContain(token)
  })

  it('vale por 1 hora', async () => {
    const { token } = await resetLink()
    const now = Date.now()
    const clock = vi.spyOn(Date, 'now').mockReturnValue(now + 3590_000)
    expect(await linkWorks('reset', token)).toBe(true)
    clock.mockReturnValue(now + 3601_000)
    expect(await linkWorks('reset', token)).toBe(false)
    expect(await resetPassword(token, 'nova-senha')).toBe(false)
  })

  it('senha curta ou longa demais é recusada sem gastar o link', async () => {
    const { token } = await resetLink()
    await expect(resetPassword(token, 'curta')).rejects.toThrow('password')
    await expect(resetPassword(token, 'x'.repeat(73))).rejects.toThrow('password')
    expect(await resetPassword(token, 'nova-senha')).toBe(true)
  })

  it('o serviço de e-mail falhou: o link daquela tentativa não vale, e a tarefa tenta de novo', async () => {
    let lost = ''
    service.mailer = (message) => {
      lost = new URL(/https?:\/\/\S+/.exec(message.text)![0]).searchParams.get('token')!
      throw new Error('fora do ar')
    }
    const warn = vi.spyOn(serverLog, 'warn').mockImplementation(() => {})
    await requestPasswordReset(ana.email, IP)
    await vi.waitFor(() => expect(warn.mock.calls.join()).toContain('nova tentativa'))
    expect(await linkWorks('reset', lost)).toBe(false)
  })
})

describe('regras do link', () => {
  it('1. o endereço vem de APP_URL', async () => {
    const { url } = await resetLink()
    expect(url.origin).toBe('https://meusite.com')
    expect(url.pathname).toBe('/entrar/nova-senha')
  })

  it('1. em produção sem APP_URL, ou com um que não é endereço, o envio é recusado', async () => {
    for (const url of ['', 'meusite.com']) {
      site({ env: 'production', url })
      await expect(requestPasswordReset(ana.email, IP)).rejects.toThrow('APP_URL')
      await expect(requestPasswordReset('ninguem@exemplo.com', IP)).rejects.toThrow('APP_URL')
      await expect(requestEmailVerification(await account(), IP)).rejects.toThrow('APP_URL')
    }
    expect(sent).toEqual([])
  })

  it('2. sem `mailer`, o link vai para o terminal em desenvolvimento e nunca em produção', async () => {
    service.mailer = null
    const lines: string[] = []
    for (const level of ['info', 'warn', 'error'] as const) {
      vi.spyOn(serverLog, level).mockImplementation((line) => void lines.push(line))
    }
    await requestPasswordReset(ana.email, IP)
    await vi.waitFor(() => expect(lines.join('\n')).toContain('/entrar/nova-senha?token='))

    lines.length = 0
    // O pedido entrou na fila em desenvolvimento, e quem a esvazia é um servidor de produção.
    await requestPasswordReset(ana.email, IP)
    site({ env: 'production' })
    await vi.waitFor(() => expect(lines.join('\n')).toContain('nova tentativa'))
    await expect(requestPasswordReset(ana.email, IP)).rejects.toThrow('mailer')
    initAuth()
    expect(lines.join('\n')).toContain('mailer')
    expect(lines.join('\n')).not.toContain('token=')
  })

  it('3. dois pedidos juntos com o mesmo código: só um troca a senha', async () => {
    const { token } = await resetLink()
    const results = await Promise.all([resetPassword(token, 'primeira'), resetPassword(token, 'segunda!')])
    expect(results.filter(Boolean)).toHaveLength(1)
    expect(await resetPassword(token, 'terceira')).toBe(false)
  })

  it('3. só segue se o `delete` disser que apagou', async () => {
    const { token } = await resetLink()
    vi.spyOn(getAccountLinks(), 'delete').mockResolvedValue(false)
    expect(await resetPassword(token, 'nova-senha')).toBe(false)
    expect(await enters(ana.password)).toBe(true)
  })

  it('4. a senha mudou depois do pedido: o link deixa de valer', async () => {
    const [first, second] = [await resetLink(), await resetLink()]
    expect(await resetPassword(second.token, 'nova-senha')).toBe(true)
    expect(await linkWorks('reset', first.token)).toBe(false)
    expect(await resetPassword(first.token, 'de-quem-achou')).toBe(false)
    expect(await enters('nova-senha')).toBe(true)
  })

  it('4. dois links da mesma conta usados juntos: só um troca', async () => {
    const [first, second] = [await resetLink(), await resetLink()]
    const results = await Promise.all([resetPassword(first.token, 'primeira'), resetPassword(second.token, 'segunda!')])
    expect(results.filter(Boolean)).toHaveLength(1)
  })

  it('4. o e-mail da conta mudou: o link que foi para o endereço antigo deixa de valer', async () => {
    const { token } = await resetLink()
    await accounts().updateAccount(await account(), { email: 'nova@exemplo.com' })
    expect(await resetPassword(token, 'nova-senha')).toBe(false)
  })

  it('5. o código de confirmar e-mail não troca senha, nem o contrário', async () => {
    const reset = await resetLink()
    await requestEmailVerification(await account(), IP)
    const verify = await mail(2)
    expect(await resetPassword(verify.token, 'nova-senha')).toBe(false)
    expect(await verifyEmail(reset.token)).toEqual({ ok: false, reason: 'invalid' })
    // Cada um continua valendo para o que é.
    expect(await verifyEmail(verify.token)).toEqual({ ok: true, email: ana.email })
    expect(await resetPassword(reset.token, 'nova-senha')).toBe(true)
  })

  it('5. o tipo também é conferido no que está guardado, e a chave tem prefixo próprio', async () => {
    const store = vi.spyOn(getAccountLinks(), 'set')
    await requestEmailVerification(await account(), IP)
    const { token } = await mail()
    const [key, link] = store.mock.calls[0]!
    expect(key).toMatch(/^verify:[0-9a-f]{64}$/)
    await getAccountLinks().set(key.replace('verify:', 'reset:'), link, 60)
    expect(await resetPassword(token, 'nova-senha')).toBe(false)
  })

  it('o link só mexe na conta para a qual foi pedido', async () => {
    const bia = await accounts().createUser({ name: 'Bia', email: 'bia@exemplo.com', password: 'da-bia-123' })
    await resetPassword((await resetLink()).token, 'nova-senha')
    expect(await enters('da-bia-123', 'bia@exemplo.com')).toBe(true)
    expect(bia.isEmailVerified?.()).toBe(false)
  })
})

describe('confirmar e trocar o e-mail', () => {
  const change = async (email: string) => {
    const before = sent.length
    await requestEmailVerification(await account(), IP, email)
    return mail(before + 1)
  }

  it('o novo só vale depois de confirmado, e a senha continua a mesma', async () => {
    const { to, token, url } = await change(' Nova@Exemplo.com ')
    expect(to).toBe('nova@exemplo.com')
    expect(url.pathname).toBe('/entrar/confirmar-email')
    expect((await account()).toJSON()).toMatchObject({ email: ana.email, emailVerified: false })
    expect(await verifyEmail(token)).toEqual({ ok: true, email: 'nova@exemplo.com' })
    expect((await account('nova@exemplo.com')).toJSON()).toMatchObject({ name: 'Ana', emailVerified: true })
    expect(await enters(ana.password, 'nova@exemplo.com')).toBe(true)
    expect(await verifyEmail(token)).toEqual({ ok: false, reason: 'invalid' })
  })

  it('outra conta já usa o endereço: quem pede não fica sabendo; quem o abre, sim', async () => {
    await accounts().createUser({ name: 'Bia', email: 'bia@exemplo.com', password: 'da-bia-123' })
    const { token } = await change('bia@exemplo.com')
    expect(await verifyEmail(token)).toEqual({ ok: false, reason: 'taken' })
    expect((await account()).toJSON().email).toBe(ana.email)
  })

  it('a pessoa trocou a senha: a troca de e-mail pedida antes, talvez por um invasor, não vale mais', async () => {
    const { token } = await change('invasor@exemplo.com')
    await resetPassword((await resetLink()).token, 'nova-senha')
    expect(await verifyEmail(token)).toEqual({ ok: false, reason: 'invalid' })
  })
})

describe('limites', () => {
  const { emailsPerHour } = authConfig.rateLimit

  it('esqueci a senha: ao estourar a cota do endereço a resposta é a mesma, com ou sem conta, e nada é enviado', async () => {
    for (const email of [ana.email, 'ninguem@exemplo.com']) {
      for (let i = 0; i < emailsPerHour + 3; i++)
        expect(await requestPasswordReset(email, `10.1.0.${i}`)).toEqual({ ok: true })
    }
    await idle()
    expect(sent).toHaveLength(emailsPerHour)
    // Os links que já chegaram à dona continuam valendo.
    expect(await linkWorks('reset', tokenOf(sent[0]!))).toBe(true)
  })

  it('por IP a espera aparece, e o pedido recusado não gasta a cota de ninguém', async () => {
    for (let i = 0; i < emailsPerHour * 10; i++) await requestPasswordReset(`p${i}@exemplo.com`, '10.2.0.1')
    expect(await requestPasswordReset('bia@exemplo.com', '10.2.0.1')).toMatchObject({ ok: false })
    expect(await getRateLimiter().attempts('mail|reset|bia@exemplo.com')).toBe(0)
  })

  it('pedir a troca para o e-mail de outra pessoa não gasta a confirmação dela, e tem teto por conta e por destino', async () => {
    const people = await Promise.all(
      ['bia', 'cris'].map((name) =>
        accounts().createUser({ name, email: `${name}@exemplo.com`, password: 'segredo123' }),
      ),
    )
    const [bia, cris] = people as [Authenticatable, Authenticatable]
    const move = (user: Authenticatable, to: string) => requestEmailVerification(user, IP, to)
    for (let i = 0; i < emailsPerHour; i++) expect(await move(bia, ana.email)).toEqual({ ok: true })
    // O teto é da Bia, para qualquer destino; e o do destino vale para outra conta também.
    expect(await move(bia, 'livre@exemplo.com')).toMatchObject({ ok: false, retryAfter: expect.any(Number) })
    expect(await move(cris, ana.email)).toMatchObject({ ok: false })
    expect(await move(cris, 'livre@exemplo.com')).toEqual({ ok: true })
    expect(await requestEmailVerification(await account(), IP)).toEqual({ ok: true })
    expect(await requestEmailVerification(bia, IP)).toEqual({ ok: true })
  })
})

describe('pedido velho', () => {
  /** O serviço de e-mail fora do ar na hora do pedido, e a tarefa mandada de novo depois. */
  const retryAfter = async (ms: number, ask: () => Promise<unknown>) => {
    vi.spyOn(serverLog, 'warn').mockImplementation(() => {})
    const store = new MemoryJobStore()
    jobs.use(store)
    const run = service.mailer
    service.mailer = () => {
      throw new Error('fora do ar')
    }
    await ask()
    await vi.waitFor(() => expect(vi.mocked(serverLog.warn).mock.calls.join()).toContain('nova tentativa'))
    service.mailer = run
    vi.useFakeTimers({ now: Date.now() + ms, toFake: ['Date'] })
    await wake.enqueue()
    await idle()
    vi.useRealTimers()
  }

  it('a tarefa que volta depois do prazo do link não manda nada', async () => {
    await retryAfter(3_700_000, () => requestPasswordReset(ana.email, IP))
    expect(sent).toEqual([])
    await retryAfter(3_500_000, () => requestPasswordReset(ana.email, IP))
    expect(sent).toHaveLength(1)
    const user = await account()
    await retryAfter(87_000_000, () => requestEmailVerification(user, IP))
    expect(sent).toHaveLength(1)
  })
})

describe('cadastro fechado', () => {
  afterEach(() => void Object.assign(authConfig.accounts, { registration: 'open' }))

  it('AUTH_REGISTRATION=closed: ninguém cria conta, e quem tem uma entra', async () => {
    Object.assign(authConfig.accounts, { registration: 'closed' })
    const bia = { name: 'Bia', email: 'bia@exemplo.com', password: 'segredo123' }
    expect(await registerUser(bia, context(), 'session')).toEqual({ ok: false, closed: true })
    expect(await account(bia.email)).toBeNull()
    expect(await enters(ana.password)).toBe(true)
  })
})
