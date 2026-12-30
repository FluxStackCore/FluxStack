/**
 * Entrar e criar conta, sem depender de quem chama: as rotas `/api/auth/*` e as Server
 * Actions passam pelas mesmas regras (inclusive o limite de tentativas).
 */
import { authConfig } from '@config/system/auth.config'
import type { Authenticatable, Guard, RequestContext } from './contracts'
import { AuthServerError, AuthValidationError } from './errors'
import { getAuthManager, getRateLimiter } from './index'

export type LoginResult =
  | { ok: true; user: Authenticatable; guard: Guard }
  /** `retryAfter`: segundos até poder tentar de novo, se passou do limite. */
  | { ok: false; retryAfter?: number }

export type RegisterResult =
  | { ok: true; user: Authenticatable; guard: Guard }
  /** Sem `retryAfter`: o e-mail está em uso. */
  | { ok: false; retryAfter?: number }

const normalizeEmail = (email: string) => email.trim().toLowerCase()

export async function attemptLogin(
  credentials: { email: string; password: string },
  context: RequestContext,
  guardName?: string,
): Promise<LoginResult> {
  const { maxAttempts, decaySeconds } = authConfig.rateLimit
  const rateLimiter = getRateLimiter()
  const email = normalizeEmail(credentials.email)
  const throttleKey = `${email}|${context.ip}`
  // Conta antes de conferir a senha: contando depois, tentativas simultâneas passariam todas.
  if ((await rateLimiter.hit(throttleKey, decaySeconds)) > maxAttempts) {
    return { ok: false, retryAfter: await rateLimiter.availableIn(throttleKey) }
  }

  const guard = getAuthManager().freshGuard(guardName, context)
  const user = await guard.attempt({ email, password: credentials.password })
  if (!user) return { ok: false }
  await rateLimiter.clear(throttleKey)
  return { ok: true, user, guard }
}

/** Cria a conta e já entra nela. `guard` é o que fez o login. */
export async function registerUser(
  data: { name: string; email: string; password: string },
  context: RequestContext,
  guardName?: string,
): Promise<RegisterResult> {
  // Antes de tudo: cada cadastro custa um hash de senha e ocupa espaço para sempre.
  const rateLimiter = getRateLimiter()
  const throttleKey = `register|${context.ip}`
  if ((await rateLimiter.hit(throttleKey, 3600)) > authConfig.rateLimit.registrationsPerHour) {
    return { ok: false, retryAfter: await rateLimiter.availableIn(throttleKey) }
  }

  const authManager = getAuthManager()
  const { guards, defaults } = authManager.getConfig()
  const provider = authManager.getProvider(guards[defaults.guard]?.provider ?? defaults.provider)
  if (!provider) throw new AuthServerError('Auth provider not available')

  const email = normalizeEmail(data.email)
  if (await provider.retrieveByCredentials({ email })) return { ok: false }
  const user = await provider.createUser({ ...data, email }).catch((error: unknown) => {
    // Outro cadastro com o mesmo e-mail terminou enquanto este gerava o hash da senha.
    if (error instanceof AuthValidationError) return null
    throw error
  })
  if (!user) return { ok: false }
  const guard = authManager.freshGuard(guardName, context)
  await guard.login(user)
  return { ok: true, user, guard }
}
