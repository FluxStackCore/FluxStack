import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import './setup'
import { authConfig } from '@config/system/auth.config'
import { getAuthManager, getRateLimiter, getSessionManager, initAuth } from '@server/auth'
import { ACCOUNT_LIMITS, attemptLogin, registerUser } from '@server/auth/accounts'
import type { InMemoryUserProvider } from '@server/auth/providers/InMemoryProvider'
import { cacheManager } from '@server/cache'
import type { TokenGuard } from '@server/auth/guards/TokenGuard'

const context = () => ({ headers: {}, cookie: {}, ip: '10.0.0.1' }) as never
const ana = { name: 'Ana', email: 'ana@exemplo.com', password: 'segredo123' }
const { maxAttempts, failuresPerHour } = authConfig.rateLimit

beforeAll(() => {
  initAuth()
})

beforeEach(async () => {
  ;(getAuthManager().getProvider('users') as InMemoryUserProvider).reset()
  await registerUser(ana, context(), 'token')
  await getRateLimiter().clear(`${ana.email}|10.0.0.1`)
  await getRateLimiter().clear('login-failures|10.0.0.1')
})

const login = (email: string, password: string) => attemptLogin({ email, password }, context(), 'token')

describe('limite de tentativas de login', () => {
  it('tentativas ao mesmo tempo não passam do limite', async () => {
    const results = await Promise.all(Array.from({ length: 40 }, (_, i) => login(ana.email, `errada${i}`)))
    const blocked = results.filter((r) => !r.ok && r.retryAfter !== undefined)
    expect(blocked).toHaveLength(40 - maxAttempts)
    expect(await login(ana.email, ana.password)).toMatchObject({ ok: false, retryAfter: expect.any(Number) })
  })

  it('a mesma senha testada em muitas contas para no limite do endereço; quem acerta não conta', async () => {
    await getRateLimiter().clear('login-failures|10.0.0.1')
    for (let i = 0; i < 3; i++) expect((await login(ana.email, ana.password)).ok).toBe(true)
    const results = await Promise.all(
      Array.from({ length: failuresPerHour + 5 }, (_, i) => login(`pessoa${i}@exemplo.com`, 'Senha123')),
    )
    expect(results.filter((r) => !r.ok && r.retryAfter !== undefined)).toHaveLength(5)
    const elsewhere = { headers: {}, cookie: {}, ip: '10.0.0.2' } as never
    expect((await attemptLogin({ email: ana.email, password: ana.password }, elsewhere, 'token')).ok).toBe(true)
  })

  it('entrar zera a contagem', async () => {
    for (let round = 0; round < 3; round++) {
      for (let i = 0; i < maxAttempts - 1; i++) await login(ana.email, 'errada')
      expect((await login(ana.email, ana.password)).ok).toBe(true)
    }
  })

  it('maiúsculas no e-mail são a mesma conta e a mesma contagem', async () => {
    expect((await login('  ANA@Exemplo.com ', ana.password)).ok).toBe(true)
    expect(await registerUser({ ...ana, email: 'Ana@Exemplo.com' }, context(), 'token')).toEqual({ ok: false })
    for (let i = 0; i < maxAttempts; i++) await login(i % 2 ? 'ANA@exemplo.com' : ana.email, 'errada')
    expect(await login(ana.email, ana.password)).toMatchObject({ ok: false, retryAfter: expect.any(Number) })
  })

  it('uma enxurrada de logins errados não derruba as sessões de quem já entrou', async () => {
    const session = await getSessionManager().create({ userId: 1 })
    const limiter = getRateLimiter()
    for (let i = 0; i < 10_050; i++) await limiter.hit(`x${i}@exemplo.com|1`, 60)
    expect(await getSessionManager().read(session)).not.toBeNull()
  })
})

describe('sessões e tokens abertos', () => {
  const tokenGuard = (token?: string) => {
    const headers = token ? { authorization: `Bearer ${token}` } : {}
    return getAuthManager().freshGuard('token', { headers, cookie: {}, ip: '10.0.0.1' } as never) as TokenGuard
  }
  const enter = async () => {
    const guard = tokenGuard()
    await guard.attempt(ana)
    return guard.getLastGeneratedToken()!
  }
  const alive = async (tokens: string[]) =>
    (await Promise.all(tokens.map((token) => tokenGuard(token).check()))).filter(Boolean).length

  it('muitas páginas em cache não derrubam quem entrou', async () => {
    const [session, token] = [await getSessionManager().create({ userId: 1 }), await enter()]
    for (let i = 0; i < 10_050; i++) await cacheManager.driver().set(`pagina:${i}`, 'x')
    expect(await getSessionManager().read(session)).not.toBeNull()
    expect(await alive([token])).toBe(1)
  })
  it('o usuário tem até AUTH_MAX_SESSIONS_PER_USER tokens; os mais antigos saem', async () => {
    const { maxPerUser } = authConfig.sessions
    const tokens: string[] = []
    for (let i = 0; i < maxPerUser + 3; i++) tokens.push(await enter())
    expect(await alive(tokens)).toBe(maxPerUser)
    expect(await alive(tokens.slice(-maxPerUser))).toBe(maxPerUser)
  })
  it('revogar todos alcança os tokens de logins simultâneos', async () => {
    const tokens = await Promise.all([enter(), enter(), enter()])
    expect(await alive(tokens)).toBe(3)
    await tokenGuard().revokeAllTokens(1)
    expect(await alive(tokens)).toBe(0)
  })
})

describe('cadastros por endereço', () => {
  const { registrationsPerHour } = authConfig.rateLimit
  const from = (ip: string) => (email: string) =>
    registerUser({ ...ana, email }, { headers: {}, cookie: {}, ip } as never, 'token')

  it('conta só as contas criadas: e-mail em uso não gasta a cota', async () => {
    const register = from('10.0.1.1')
    for (let i = 0; i < registrationsPerHour + 5; i++) expect(await register(ana.email)).toEqual({ ok: false })
    expect((await register('nova@exemplo.com')).ok).toBe(true)
  })
  it('cadastros simultâneos não passam do limite, e o que falhou devolve a vaga', async () => {
    const register = from('10.0.1.2')
    const same = await Promise.all(Array.from({ length: 5 }, () => register('uma-so@exemplo.com')))
    expect(same.filter(({ ok }) => ok)).toHaveLength(1)
    const results = await Promise.all(Array.from({ length: 40 }, (_, i) => register(`p${i}@exemplo.com`)))
    expect(results.filter(({ ok }) => ok)).toHaveLength(registrationsPerHour - 1)
    expect(await register('mais-uma@exemplo.com')).toMatchObject({ ok: false, retryAfter: expect.any(Number) })
  })
  it('as tentativas também têm teto: cada uma consulta as contas', async () => {
    const register = from('10.0.1.3')
    for (let i = 0; i < registrationsPerHour * 10; i++) await register(ana.email)
    expect(await register(ana.email)).toMatchObject({ retryAfter: expect.any(Number) })
  })
})

describe('tamanho dos dados', () => {
  it('texto gigante é recusado antes do limitador e do hash da senha', async () => {
    const hit = vi.spyOn(getRateLimiter(), 'hit')
    const verify = vi.spyOn(Bun.password, 'verify')
    const huge = 'x'.repeat(ACCOUNT_LIMITS.email)
    expect(await login(`${huge}@exemplo.com`, 'x')).toEqual({ ok: false })
    expect(await login(ana.email, 'x'.repeat(ACCOUNT_LIMITS.password + 1))).toEqual({ ok: false })
    for (const field of ['name', 'email', 'password'] as const) {
      const data = { ...ana, [field]: `${'x'.repeat(ACCOUNT_LIMITS[field])}@exemplo.com` }
      await expect(registerUser(data, context(), 'token')).rejects.toThrow(field)
    }
    expect(hit).not.toHaveBeenCalled()
    expect(verify).not.toHaveBeenCalled()
    hit.mockRestore()
    verify.mockRestore()
  })
})

describe('contas', () => {
  it('confere uma senha mesmo se o e-mail não existe, para o tempo não revelar quem tem conta', async () => {
    const verify = vi.spyOn(Bun.password, 'verify')
    for (const guard of ['token', 'session']) {
      verify.mockClear()
      expect((await attemptLogin({ email: `ninguem-${guard}@exemplo.com`, password: 'x' }, context(), guard)).ok).toBe(
        false,
      )
      expect(verify).toHaveBeenCalledTimes(1)
    }
    verify.mockRestore()
  })

  it('dois cadastros simultâneos com o mesmo e-mail criam uma conta só', async () => {
    const bia = { name: 'Bia', email: 'bia@exemplo.com', password: 'segredo123' }
    const results = await Promise.all([registerUser(bia, context(), 'token'), registerUser(bia, context(), 'token')])
    expect(results.filter(({ ok }) => ok)).toHaveLength(1)
  })
})
