// Limites de login quando várias pessoas dividem um endereço, ou uma pessoa tem muitos (#123). A história inteira, nas três
// formas de guardar: tests/integration/auth/account-stores.test.ts.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import './setup'
import { signIn } from '@client/src/pages/entrar/actions'
import { limitAddress } from '@core/utils/client-ip'
import { authConfig } from '@config/system/auth.config'
import { getAuthManager, initAuth } from '@server/auth'
import { requestPasswordReset } from '@server/auth/accountEmails'
import { attemptLogin, registerUser } from '@server/auth/accounts'
import { DEVICE_COOKIE } from '@server/auth/knownDevice'
import { runAction } from '@server/testing'

const ana = { name: 'Ana', email: 'ana@exemplo.com', password: 'segredo123' }
const { failuresPerAccount, failuresPerHour, maxAttempts, registrationsPerHour, emailsPerHour } = authConfig.rateLimit

function browser(ip: string, device = '') {
  const cookies: Record<string, string> = { [DEVICE_COOKIE]: device }
  const context = {
    headers: {},
    cookie: { [DEVICE_COOKIE]: { value: device, set: () => {} } },
    setCookie: (name: string, value: string) => void (cookies[name] = value),
    removeCookie: () => {},
    ip,
  }
  const login = (password = ana.password, email = ana.email) => attemptLogin({ email, password }, context, 'session')
  return { cookies, context, login }
}
/** Erros de muitos endereços na mesma conta, até o teto dela. */
async function siege() {
  for (let i = 0; i <= failuresPerAccount; i++) await browser(`10.${i >> 8}.${i & 255}.1`).login('palpite')
}

beforeEach(async () => {
  initAuth()
  await getAuthManager().getProvider('users')!.createUser(ana)
})
afterEach(() => vi.restoreAllMocks())

it('limitAddress: o IPv4 inteiro, o /64 do IPv6, e o IPv4 escrito como IPv6', () => {
  const same = ['2001:db8:abcd:12::1', '2001:0DB8:abcd:0012:ffff:1:2:3', '2001:db8:abcd:12:0:0:0:9%eth0']
  expect(new Set(same.map(limitAddress))).toEqual(new Set(['2001:db8:abcd:12::/64']))
  expect(limitAddress('2001:db8:abcd:13::1')).toBe('2001:db8:abcd:13::/64')
  expect(limitAddress('fe80::1')).toBe('fe80:0:0:0::/64')
  expect(['203.0.113.7', '::ffff:203.0.113.7', '::1', 'x'].map(limitAddress)).toEqual([
    '203.0.113.7',
    '203.0.113.7',
    '::1',
    'x',
  ])
})

describe('um /64 é um endereço só', () => {
  const v6 = (i: number) => `2001:db8:abcd:12::${i.toString(16)}`
  it('no login, no cadastro e no "esqueci a senha"', async () => {
    const logins = []
    for (let i = 1; i <= maxAttempts + 3; i++) logins.push(await browser(v6(i)).login('palpite'))
    expect(logins.filter((result) => !result.ok && result.retryAfter !== undefined)).toHaveLength(3)

    let created = 0
    for (let i = 1; i <= registrationsPerHour + 3; i++) {
      const account = { ...ana, email: `c${i}@exemplo.com` }
      if ((await registerUser(account, browser(v6(i)).context, 'session')).ok) created++
    }
    expect(created).toBe(registrationsPerHour)

    let accepted = 0
    for (let i = 1; i <= emailsPerHour * 10 + 3; i++) {
      if ((await requestPasswordReset(`p${i}@exemplo.com`, v6(i))).ok) accepted++
    }
    expect(accepted).toBe(emailsPerHour * 10)
  })
})

describe('o endereço já errou demais', () => {
  beforeEach(async () => {
    for (let i = 0; i < failuresPerHour; i++) await browser('172.18.0.2').login('errada', `x${i}@exemplo.com`)
  })

  it('a senha certa entra; a errada continua recebendo o aviso de espera', async () => {
    expect((await browser('172.18.0.2').login()).ok).toBe(true)
    expect(await browser('172.18.0.2').login('errada')).toEqual({ ok: false, retryAfter: expect.any(Number) })
  })

  it('as senhas dali são conferidas uma de cada vez, e as dos outros endereços não esperam', async () => {
    const provider = getAuthManager().getProvider('users')!
    const check = provider.validateCredentials.bind(provider)
    let [now, most] = [0, 0]
    vi.spyOn(provider, 'validateCredentials').mockImplementation(async (user, credentials) => {
      most = Math.max(most, ++now)
      await new Promise((resolve) => setTimeout(resolve, 5))
      now--
      return check(user, credentials)
    })
    await Promise.all(Array.from({ length: maxAttempts }, () => browser('172.18.0.2').login('errada')))
    expect(most).toBe(1)
    await Promise.all(Array.from({ length: maxAttempts }, () => browser('172.18.0.3').login('errada')))
    expect(most).toBe(maxAttempts)
  })
})

describe('muitos endereços na mesma conta', () => {
  it('ao passar do teto, nem a senha é conferida, exista a conta ou não', async () => {
    await siege()
    const check = vi.spyOn(Bun.password, 'verify')
    expect(await browser('192.0.2.1').login()).toEqual({ ok: false, retryAfter: expect.any(Number) })
    expect(check).not.toHaveBeenCalled()
  })

  it('a dona entra pelo navegador que já usou; o cookie dele não serve para a conta de outra pessoa', async () => {
    const mine = browser('198.51.100.1')
    await mine.login()
    const device = mine.cookies[DEVICE_COOKIE]!
    await siege()
    expect((await browser('198.51.100.9', device).login()).ok).toBe(true)
    expect((await browser('198.51.100.9', 'x'.repeat(43)).login()).ok).toBe(false)

    await getAuthManager()
      .getProvider('users')!
      .createUser({ ...ana, email: 'bia@exemplo.com' })
    for (let i = 0; i <= failuresPerAccount; i++) await browser(`11.0.${i}.1`).login('palpite', 'bia@exemplo.com')
    expect((await browser('198.51.100.9', device).login(ana.password, 'bia@exemplo.com')).ok).toBe(false)
  })

  it('quem conhece o navegador ainda tem o limite por conta e endereço', async () => {
    const mine = browser('198.51.100.1')
    await mine.login()
    const again = () => browser('198.51.100.1', mine.cookies[DEVICE_COOKIE]).login('errada')
    for (let i = 0; i < maxAttempts; i++) await again()
    expect(await again()).toMatchObject({ retryAfter: expect.any(Number) })
  })

  it('a tela diz como sair, e o cookie do navegador é gravado pela Server Action', async () => {
    const form = (password: string) => {
      const data = new FormData()
      data.set('email', ana.email)
      data.set('password', password)
      return data
    }
    expect(await runAction(signIn, { args: [{}, form(ana.password)] })).toEqual({ redirect: '/blog' })
    await siege()
    const { value } = await runAction(signIn, { args: [{}, form(ana.password)], ip: '192.0.2.1' })
    expect(value?.error).toMatch(/em \d+ horas\. Se a conta é sua, "Esqueci a senha"/)
  })
})
