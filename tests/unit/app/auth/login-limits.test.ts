import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import './setup'
import { authConfig } from '@config/system/auth.config'
import { getAuthManager, getRateLimiter, initAuth } from '@server/auth'
import { attemptLogin, registerUser } from '@server/auth/accounts'
import type { InMemoryUserProvider } from '@server/auth/providers/InMemoryProvider'
import { cacheManager } from '@server/cache'

const context = () => ({ headers: {}, cookie: {}, ip: '10.0.0.1' }) as never
const ana = { name: 'Ana', email: 'ana@exemplo.com', password: 'segredo123' }
const { maxAttempts } = authConfig.rateLimit

beforeAll(() => {
  initAuth()
})

beforeEach(async () => {
  ;(getAuthManager().getProvider('memory') as InMemoryUserProvider).reset()
  await registerUser(ana, context(), 'token')
  await getRateLimiter().clear(`${ana.email}|10.0.0.1`)
})

const login = (email: string, password: string) => attemptLogin({ email, password }, context(), 'token')

describe('limite de tentativas de login', () => {
  it('tentativas ao mesmo tempo não passam do limite', async () => {
    const results = await Promise.all(Array.from({ length: 40 }, (_, i) => login(ana.email, `errada${i}`)))
    const blocked = results.filter((r) => !r.ok && r.retryAfter !== undefined)
    expect(blocked).toHaveLength(40 - maxAttempts)
    expect(await login(ana.email, ana.password)).toMatchObject({ ok: false, retryAfter: expect.any(Number) })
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
    await cacheManager.driver().set('session:viva', { userId: 1 }, 60)
    const limiter = getRateLimiter()
    for (let i = 0; i < 10_050; i++) await limiter.hit(`x${i}@exemplo.com|1`, 60)
    expect(await cacheManager.driver().has('session:viva')).toBe(true)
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
