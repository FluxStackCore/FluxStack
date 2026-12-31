/**
 * FluxStack Auth System
 *
 * Sistema de autenticação modular inspirado no Laravel.
 * Guard + Provider pattern com session e token support.
 *
 * ```ts
 * import { auth, guest, initAuth, getAuthManager } from '@server/auth'
 *
 * // Inicializar (no boot da app)
 * initAuth()
 *
 * // Proteger rotas
 * app.use(auth()).get('/me', ({ user }) => user.toJSON())
 * app.use(guest()).post('/login', loginHandler)
 *
 * // Usar auth manager diretamente
 * const manager = getAuthManager()
 * const guard = manager.guard('session')
 * const user = await guard.attempt({ email, password })
 * ```
 */

// Contracts
export type {
  Authenticatable,
  Guard,
  UserProvider,
  RequestContext,
  CookieOptions,
  GuardConfig,
  GuardFactory,
} from './contracts'

// Auth Manager
export { AuthManager } from './AuthManager'
export type { AuthManagerConfig, ProviderConfig } from './AuthManager'

// Hash
export { HashManager, Hash, getHashManager, setHashManager } from './HashManager'
export type { HashAlgorithm, HashOptions } from './HashManager'

// Rate Limiter
export { RateLimiter } from './RateLimiter'

// Guards
export { SessionGuard } from './guards/SessionGuard'
export { TokenGuard } from './guards/TokenGuard'

// Providers
export { InMemoryUserProvider, InMemoryUser } from './providers/InMemoryProvider'

// Sessions
export { SessionManager } from './sessions/SessionManager'
export type { SessionData, SessionConfig } from './sessions/SessionManager'

// Middleware
export { auth, guest, authOptional } from './middleware'

// ===== Boot =====

import { AuthManager } from './AuthManager'
import { mailProblem } from './siteAddress'
import { HashManager, setHashManager } from './HashManager'
import { RateLimiter } from './RateLimiter'
import { SessionManager } from './sessions/SessionManager'
import { InMemoryUserProvider } from './providers/InMemoryProvider'
import { setAuthManagerForMiddleware, buildRequestContext } from './middleware'
import { cacheManager, MemoryCacheDriver, type CacheDriver } from '@server/cache'
import type { UserProvider } from './contracts'
import { processSingleton } from '@core/plugins/built-in/rsc/scope'
import { authConfig } from '@config/system/auth.config'
import { sessionConfig } from '@config/system/session.config'
import { serverLog } from '@core/utils/server-log'

interface AuthInstances {
  authManager: AuthManager
  rateLimiter: RateLimiter
  sessionManager: SessionManager
  liveTickets: CacheDriver
  accountLinks: CacheDriver
  knownDevices: CacheDriver
}

/** Um por processo: as Server Actions rodam em outra cópia deste módulo. */
const instances = processSingleton<Partial<AuthInstances>>('auth', () => ({}))

export interface AuthOptions {
  /** Onde ficam as contas. Sem ele, na memória: somem ao reiniciar. */
  provider?: UserProvider
  /** Onde ficam sessões, tokens e a contagem de tentativas. Sem ele, na memória. */
  sessionStore?: CacheDriver
}

/**
 * Inicializa o sistema de auth.
 * Deve ser chamado uma vez no boot da aplicação.
 *
 *   initAuth({ provider: new SqliteUserProvider(), sessionStore: new SqliteSessionStore() })
 */
export function initAuth({ provider, sessionStore }: AuthOptions = {}): AuthInstances {
  // 1. Configurar Hash
  const hashManager = new HashManager({
    algorithm: authConfig.passwords.hashAlgorithm as 'bcrypt' | 'argon2id',
    bcryptRounds: authConfig.passwords.bcryptRounds,
  })
  setHashManager(hashManager)

  // 2. Criar Session Manager
  // Em memória, sessões e tokens têm espaço próprio: páginas em cache não tiram ninguém do ar.
  // Um driver externo (Redis) serve a todos: é ele que as várias instâncias compartilham.
  const cache = sessionStore ?? cacheManager.driver()
  const inMemory = !sessionStore && cache instanceof MemoryCacheDriver
  const authCache = inMemory ? new MemoryCacheDriver({ maxEntries: 100_000, maxBytes: 100_000_000 }) : cache
  const { maxPerUser } = authConfig.sessions
  const sessionManager = new SessionManager(authCache, {
    lifetime: sessionConfig.lifetime,
    maxLifetime: sessionConfig.maxLifetime,
    cookieName: sessionConfig.cookieName,
    httpOnly: sessionConfig.httpOnly,
    secure: sessionConfig.secure,
    sameSite: sessionConfig.sameSite as 'strict' | 'lax' | 'none',
    path: sessionConfig.path,
    domain: sessionConfig.domain || undefined,
    maxPerUser,
  })

  // 3. Criar Rate Limiter
  // Também à parte: uma enxurrada de tentativas encheria o cache e apagaria as sessões.
  const rateLimiter = new RateLimiter(inMemory ? new MemoryCacheDriver() : cache)

  // Idem: pedir bilhetes sem parar não pode apagar sessões.
  const liveTickets = inMemory ? new MemoryCacheDriver() : cache

  const accountLinks = inMemory ? new MemoryCacheDriver() : cache
  const knownDevices = inMemory ? new MemoryCacheDriver({ maxEntries: 100_000 }) : cache

  const problem = mailProblem()
  if (problem) serverLog.warn(`"Esqueci a senha" e a confirmação de e-mail não funcionam neste servidor: ${problem}.`)

  // 4. Criar Auth Manager
  const authManager = new AuthManager(
    {
      defaults: {
        guard: authConfig.defaults.guard,
        provider: 'users',
      },
      guards: {
        session: {
          driver: 'session',
          provider: 'users',
        },
        token: {
          driver: 'token',
          provider: 'users',
          tokenTtl: authConfig.token.ttl,
          maxPerUser,
        },
      },
      providers: {
        users: { driver: 'instance' },
      },
    },
    sessionManager,
    authCache,
  )

  // 5. Contas
  authManager.registerProvider('users', provider ?? new InMemoryUserProvider())

  // 6. Conectar middleware
  setAuthManagerForMiddleware(authManager)

  return Object.assign(instances, { authManager, rateLimiter, sessionManager, liveTickets, accountLinks, knownDevices })
}

function initialized<T>(instance: T | undefined): T {
  if (!instance) {
    throw new Error(
      'O login não foi iniciado: chame initAuth() antes. Num teste de Server Action, use `runAction`, de @server/testing.',
    )
  }
  return instance
}

/** Retorna o AuthManager (deve ser chamado após initAuth) */
export function getAuthManager(): AuthManager {
  return initialized(instances.authManager)
}

/** Retorna o RateLimiter (deve ser chamado após initAuth) */
export function getRateLimiter(): RateLimiter {
  return initialized(instances.rateLimiter)
}

/** Retorna o SessionManager (deve ser chamado após initAuth) */
export function getSessionManager(): SessionManager {
  return initialized(instances.sessionManager)
}

/** Bilhetes da conexão Live (ver ./live.ts). */
export function getLiveTickets(): CacheDriver {
  return initialized(instances.liveTickets)
}

/** Códigos dos links mandados por e-mail (ver ./accountEmails.ts). */
export function getAccountLinks(): CacheDriver {
  return initialized(instances.accountLinks)
}

/** Navegadores em que cada pessoa já entrou (ver ./knownDevice.ts). */
export function getKnownDevices(): CacheDriver {
  return initialized(instances.knownDevices)
}

export { buildRequestContext }
