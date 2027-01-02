import './setup'
import { createHash } from 'node:crypto'
import { describe, it, expect, beforeEach, vi } from 'vitest'
import { SessionGuard } from '@app/server/auth/guards/SessionGuard'
import { TokenGuard } from '@app/server/auth/guards/TokenGuard'
import { InMemoryUserProvider } from '@app/server/auth/providers/InMemoryProvider'
import { SessionManager } from '@app/server/auth/sessions/SessionManager'
import { MemoryCacheDriver } from '@app/server/cache/MemoryDriver'
import { HashManager, setHashManager } from '@app/server/auth/HashManager'
import type { RequestContext } from '@app/server/auth/contracts'

// Helper to create mock request context
function createMockRequestContext(overrides: Partial<RequestContext> = {}): RequestContext {
  const cookies: Record<string, string> = {}

  return {
    headers: {},
    cookie: new Proxy({} as any, {
      get(_, name: string) {
        return {
          value: cookies[name] ?? '',
          set(opts: any) {
            if (opts.maxAge === 0) {
              delete cookies[name]
            } else {
              cookies[name] = opts.value ?? ''
            }
          },
        }
      },
    }),
    setCookie: (name: string, value: string, _options?: any) => {
      cookies[name] = value
    },
    removeCookie: (name: string) => {
      delete cookies[name]
    },
    ip: '127.0.0.1',
    ...overrides,
  }
}

describe('SessionGuard', () => {
  let guard: SessionGuard
  let provider: InMemoryUserProvider
  let sessions: SessionManager
  let cache: MemoryCacheDriver

  beforeEach(() => {
    setHashManager(new HashManager({ algorithm: 'bcrypt', bcryptRounds: 4 }))
    cache = new MemoryCacheDriver()
    provider = new InMemoryUserProvider()
    sessions = new SessionManager(cache, { lifetime: 3600, cookieName: 'test_session' })
    guard = new SessionGuard('session', provider, sessions)
  })

  describe('attempt', () => {
    it('should authenticate with valid credentials', async () => {
      await provider.createUser({ name: 'John', email: 'john@test.com', password: 'secret123' })
      const ctx = createMockRequestContext()
      guard.setRequest(ctx)

      const user = await guard.attempt({ email: 'john@test.com', password: 'secret123' })
      expect(user).not.toBeNull()
      expect(user?.getAuthId()).toBe(1)
    })

    it('should return null for invalid password', async () => {
      await provider.createUser({ name: 'John', email: 'john@test.com', password: 'secret123' })
      const ctx = createMockRequestContext()
      guard.setRequest(ctx)

      const user = await guard.attempt({ email: 'john@test.com', password: 'wrong' })
      expect(user).toBeNull()
    })

    it('should return null for unknown email', async () => {
      const ctx = createMockRequestContext()
      guard.setRequest(ctx)

      const user = await guard.attempt({ email: 'unknown@test.com', password: 'secret' })
      expect(user).toBeNull()
    })

    it('should create a session after successful attempt', async () => {
      await provider.createUser({ name: 'John', email: 'john@test.com', password: 'secret123' })
      const ctx = createMockRequestContext()
      guard.setRequest(ctx)

      await guard.attempt({ email: 'john@test.com', password: 'secret123' })
      expect(await guard.check()).toBe(true)
    })
  })

  describe('user', () => {
    it('should return null when not authenticated', async () => {
      const ctx = createMockRequestContext()
      guard.setRequest(ctx)

      expect(await guard.user()).toBeNull()
    })

    it('should return user after login', async () => {
      const created = await provider.createUser({ name: 'John', email: 'john@test.com', password: 'secret123' })
      const ctx = createMockRequestContext()
      guard.setRequest(ctx)

      await guard.login(created)
      const user = await guard.user()
      expect(user).not.toBeNull()
      expect(user?.getAuthId()).toBe(1)
    })
  })

  describe('check/guest', () => {
    it('should return check=false and guest=true when not authenticated', async () => {
      const ctx = createMockRequestContext()
      guard.setRequest(ctx)

      expect(await guard.check()).toBe(false)
      expect(await guard.guest()).toBe(true)
    })

    it('should return check=true and guest=false after login', async () => {
      const created = await provider.createUser({ name: 'John', email: 'john@test.com', password: 'secret123' })
      const ctx = createMockRequestContext()
      guard.setRequest(ctx)

      await guard.login(created)
      expect(await guard.check()).toBe(true)
      expect(await guard.guest()).toBe(false)
    })
  })

  it('entrar em outra conta sem sair não leva o que a sessão da primeira guardava', async () => {
    const [ana, bia] = await Promise.all(
      ['ana', 'bia'].map((name) => provider.createUser({ name, email: `${name}@test.com`, password: 'secret123' })),
    )
    const keep = async () => (await sessions.read((await guard.sessionId()) ?? ''))?.carrinho
    guard.setRequest(createMockRequestContext())
    await guard.login(ana!)
    await sessions.put((await guard.sessionId()) ?? '', 'carrinho', ['livro'])
    await guard.login(ana!)
    expect(await keep()).toEqual(['livro'])
    await guard.login(bia!)
    expect(await keep()).toBeUndefined()
    expect(await guard.id()).toBe(bia!.getAuthId())
  })

  describe('logout', () => {
    it('should clear the session', async () => {
      const created = await provider.createUser({ name: 'John', email: 'john@test.com', password: 'secret123' })
      const ctx = createMockRequestContext()
      guard.setRequest(ctx)

      await guard.login(created)
      expect(await guard.check()).toBe(true)

      await guard.logout()
      expect(await guard.check()).toBe(false)
      expect(await guard.user()).toBeNull()
    })
  })

  describe('cookies', () => {
    it('saem com os atributos da configuração', async () => {
      const strict = { secure: true, sameSite: 'strict', path: '/app', domain: 'app.test' } as const
      const secure = new SessionGuard('session', provider, new SessionManager(cache, strict))
      const setCookie = vi.fn()
      secure.setRequest(createMockRequestContext({ setCookie }))
      await secure.login(await provider.createUser({ name: 'John', email: 'john@test.com', password: 'secret123' }))
      expect(setCookie).toHaveBeenCalledTimes(2)
      const [session, mark] = setCookie.mock.calls.map(([, , options]) => options)
      expect(session).toMatchObject({ ...strict, httpOnly: true })
      expect(mark).toMatchObject({ ...strict, httpOnly: false })
    })
  })

  describe('validate', () => {
    it('should return true for valid credentials without logging in', async () => {
      await provider.createUser({ name: 'John', email: 'john@test.com', password: 'secret123' })
      const ctx = createMockRequestContext()
      guard.setRequest(ctx)

      const valid = await guard.validate({ email: 'john@test.com', password: 'secret123' })
      expect(valid).toBe(true)
      // Should NOT be logged in
      expect(await guard.check()).toBe(false)
    })
  })
})

describe('TokenGuard', () => {
  let guard: TokenGuard
  let provider: InMemoryUserProvider
  let cache: MemoryCacheDriver

  beforeEach(() => {
    setHashManager(new HashManager({ algorithm: 'bcrypt', bcryptRounds: 4 }))
    cache = new MemoryCacheDriver()
    provider = new InMemoryUserProvider()
    guard = new TokenGuard('token', provider, cache, 3600)
  })

  describe('attempt', () => {
    it('should authenticate and generate token', async () => {
      await provider.createUser({ name: 'John', email: 'john@test.com', password: 'secret123' })
      const ctx = createMockRequestContext()
      guard.setRequest(ctx)

      const user = await guard.attempt({ email: 'john@test.com', password: 'secret123' })
      expect(user).not.toBeNull()

      const token = guard.getLastGeneratedToken()
      expect(token).not.toBeNull()
      expect(typeof token).toBe('string')
    })

    // Security: the plain-text token must not linger in the guard instance after
    // being consumed (specs/01-backend FP-1). getLastGeneratedToken() is one-shot.
    it('getLastGeneratedToken is one-shot — second read returns null', async () => {
      await provider.createUser({ name: 'Jane', email: 'jane@test.com', password: 'secret123' })
      const ctx = createMockRequestContext()
      guard.setRequest(ctx)

      await guard.attempt({ email: 'jane@test.com', password: 'secret123' })

      const first = guard.getLastGeneratedToken()
      const second = guard.getLastGeneratedToken()
      expect(first).not.toBeNull()
      expect(second).toBeNull() // token was cleared after the first read
    })

    it('setRequest clears any token from a previous request', async () => {
      await provider.createUser({ name: 'Jane', email: 'jane@test.com', password: 'secret123' })
      guard.setRequest(createMockRequestContext())
      await guard.attempt({ email: 'jane@test.com', password: 'secret123' })

      // A new request arrives before the previous token was read.
      guard.setRequest(createMockRequestContext())
      expect(guard.getLastGeneratedToken()).toBeNull()
    })

    it('should return null for invalid credentials', async () => {
      await provider.createUser({ name: 'John', email: 'john@test.com', password: 'secret123' })
      const ctx = createMockRequestContext()
      guard.setRequest(ctx)

      const user = await guard.attempt({ email: 'john@test.com', password: 'wrong' })
      expect(user).toBeNull()
    })
  })

  describe('user (via bearer token)', () => {
    it('should resolve user from Authorization header', async () => {
      await provider.createUser({ name: 'John', email: 'john@test.com', password: 'secret123' })
      const loginCtx = createMockRequestContext()
      guard.setRequest(loginCtx)
      await guard.attempt({ email: 'john@test.com', password: 'secret123' })

      const token = guard.getLastGeneratedToken()!

      // New request with the token
      const newGuard = new TokenGuard('token', provider, cache, 3600)
      const requestCtx = createMockRequestContext({
        headers: { authorization: `Bearer ${token}` },
      })
      newGuard.setRequest(requestCtx)

      const user = await newGuard.user()
      expect(user).not.toBeNull()
      expect(user?.getAuthId()).toBe(1)
    })

    it('should return null for invalid token', async () => {
      const ctx = createMockRequestContext({
        headers: { authorization: 'Bearer invalid-token' },
      })
      guard.setRequest(ctx)

      const user = await guard.user()
      expect(user).toBeNull()
    })

    it('should return null without Authorization header', async () => {
      const ctx = createMockRequestContext()
      guard.setRequest(ctx)

      const user = await guard.user()
      expect(user).toBeNull()
    })
  })

  describe('logout', () => {
    it('should revoke the current token', async () => {
      await provider.createUser({ name: 'John', email: 'john@test.com', password: 'secret123' })
      const ctx = createMockRequestContext()
      guard.setRequest(ctx)
      await guard.attempt({ email: 'john@test.com', password: 'secret123' })
      const token = guard.getLastGeneratedToken()!

      // Logout with the token
      const logoutCtx = createMockRequestContext({
        headers: { authorization: `Bearer ${token}` },
      })
      guard.setRequest(logoutCtx)
      await guard.logout()

      // Token should be invalid now
      const checkGuard = new TokenGuard('token', provider, cache, 3600)
      const checkCtx = createMockRequestContext({
        headers: { authorization: `Bearer ${token}` },
      })
      checkGuard.setRequest(checkCtx)

      const user = await checkGuard.user()
      expect(user).toBeNull()
    })
  })

  describe('troca de senha', () => {
    const userWith = (token: string) => {
      const checkGuard = new TokenGuard('token', provider, cache, 3600)
      checkGuard.setRequest(createMockRequestContext({ headers: { authorization: `Bearer ${token}` } }))
      return checkGuard.user()
    }

    it('os tokens de antes deixam de valer', async () => {
      const john = await provider.createUser({ name: 'John', email: 'john@test.com', password: 'secret123' })
      guard.setRequest(createMockRequestContext())
      await guard.login(john)
      const token = guard.getLastGeneratedToken()!
      expect(await userWith(token)).not.toBeNull()

      const account = provider.getAll()[0]!
      account.passwordHash = await new HashManager({ bcryptRounds: 4 }).make('outra-senha')
      expect(await userWith(token)).toBeNull()

      guard.setRequest(createMockRequestContext())
      await guard.login(account)
      expect(await userWith(guard.getLastGeneratedToken()!)).not.toBeNull()
    })

    it('token guardado por uma versão anterior, sem a marca da senha, continua até vencer', async () => {
      await provider.createUser({ name: 'John', email: 'john@test.com', password: 'secret123' })
      const key = `auth_token:${createHash('sha256').update('antigo').digest('hex')}`
      await cache.set(key, { userId: 1, createdAt: Date.now(), expiresAt: null })
      expect(await userWith('antigo')).not.toBeNull()
    })
  })

  it('o token nunca é guardado como o cliente o recebe', async () => {
    await provider.createUser({ name: 'John', email: 'john@test.com', password: 'secret123' })
    const set = vi.spyOn(cache, 'set')
    guard.setRequest(createMockRequestContext())
    await guard.attempt({ email: 'john@test.com', password: 'secret123' })
    const token = guard.getLastGeneratedToken()!
    expect(set).toHaveBeenCalled()
    expect(JSON.stringify(set.mock.calls)).not.toContain(token)
  })

  describe('revokeAllTokens', () => {
    it('should invalidate all tokens for a user', async () => {
      await provider.createUser({ name: 'John', email: 'john@test.com', password: 'secret123' })

      // Generate multiple tokens
      const tokens: string[] = []
      for (let i = 0; i < 3; i++) {
        const g = new TokenGuard('token', provider, cache, 3600)
        const ctx = createMockRequestContext()
        g.setRequest(ctx)
        await g.attempt({ email: 'john@test.com', password: 'secret123' })
        tokens.push(g.getLastGeneratedToken()!)
      }

      // Revoke all
      await guard.revokeAllTokens(1)

      // All tokens should be invalid
      for (const token of tokens) {
        const g = new TokenGuard('token', provider, cache, 3600)
        const ctx = createMockRequestContext({ headers: { authorization: `Bearer ${token}` } })
        g.setRequest(ctx)
        expect(await g.user()).toBeNull()
      }
    })
  })
})
