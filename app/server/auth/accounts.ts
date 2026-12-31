/**
 * Entrar e criar conta, sem depender de quem chama: as rotas `/api/auth/*` e as Server
 * Actions passam pelas mesmas regras (inclusive o limite de tentativas).
 */
import { authConfig } from '@config/system/auth.config'
import type { Authenticatable, Guard, RequestContext, UserProvider } from './contracts'
import { isEmailReserved } from './emailUndo'
import { AuthServerError, AuthValidationError } from './errors'
import { getAuthManager, getRateLimiter } from './index'

export type LoginResult =
  | { ok: true; user: Authenticatable; guard: Guard }
  /** `retryAfter`: segundos até poder tentar de novo, se passou do limite. */
  | { ok: false; retryAfter?: number }

export type RegisterResult =
  | { ok: true; user: Authenticatable; guard: Guard }
  /** `closed`: o site não aceita cadastros (AUTH_REGISTRATION). Sem ele nem `retryAfter`: o e-mail está em uso. */
  | { ok: false; retryAfter?: number; closed?: true }

/**
 * Maior texto aceito, aqui, nas rotas e nas Server Actions. Sem isso, um e-mail de megabytes ficaria
 * na memória do limitador a cada tentativa de login.
 */
export const ACCOUNT_LIMITS = { name: 80, email: 200, password: 72, passwordMin: 6 } as const

/** Tentativas de cadastro aceitas para cada conta que o endereço pode criar. */
const ATTEMPTS_PER_REGISTRATION = 10

const tooLong = (data: { name?: string; email: string; password: string }) =>
  (['name', 'email', 'password'] as const).find((field) => (data[field]?.length ?? 0) > ACCOUNT_LIMITS[field])

export const normalizeEmail = (email: string) => email.trim().toLowerCase()

/** Onde estão as contas do guard padrão. */
export function accountsProvider(): UserProvider {
  const authManager = getAuthManager()
  const { guards, defaults } = authManager.getConfig()
  const provider = authManager.getProvider(guards[defaults.guard]?.provider ?? defaults.provider)
  if (!provider) throw new AuthServerError('Auth provider not available')
  return provider
}

/** O mesmo, para mudar uma conta. Um provider feito antes da 1.26 pode não saber. */
export function accountUpdater() {
  const provider = accountsProvider()
  if (canUpdateAccounts(provider)) return provider
  throw new AuthServerError('O provider de contas não tem `updateAccount`: ver UserProvider, em auth/contracts.ts')
}

export const canUpdateAccounts = (
  provider: UserProvider,
): provider is UserProvider & Required<Pick<UserProvider, 'updateAccount'>> => provider.updateAccount !== undefined

export function assertNewPassword(password: string): void {
  const { password: max, passwordMin: min } = ACCOUNT_LIMITS
  if (password.length >= min && password.length <= max) return
  throw new AuthValidationError(`password: ${min} to ${max} characters`, 'password')
}

export async function attemptLogin(
  credentials: { email: string; password: string },
  context: RequestContext,
  guardName?: string,
): Promise<LoginResult> {
  if (tooLong(credentials)) return { ok: false }
  const { maxAttempts, decaySeconds, failuresPerHour } = authConfig.rateLimit
  const rateLimiter = getRateLimiter()
  const email = normalizeEmail(credentials.email)
  const throttleKey = `${email}|${context.ip}`
  // Conta antes de conferir a senha: contando depois, tentativas simultâneas passariam todas.
  if ((await rateLimiter.hit(throttleKey, decaySeconds)) > maxAttempts) {
    return { ok: false, retryAfter: await rateLimiter.availableIn(throttleKey) }
  }
  const failuresKey = `login-failures|${context.ip}`
  if ((await rateLimiter.hit(failuresKey, 3600)) > failuresPerHour) {
    return { ok: false, retryAfter: await rateLimiter.availableIn(failuresKey) }
  }

  const guard = getAuthManager().freshGuard(guardName, context)
  const user = await guard.attempt({ email, password: credentials.password })
  if (!user) return { ok: false }
  await Promise.all([rateLimiter.clear(throttleKey), rateLimiter.release(failuresKey)])
  return { ok: true, user, guard }
}

/** Cria a conta e já entra nela. `guard` é o que fez o login. */
export async function registerUser(
  data: { name: string; email: string; password: string },
  context: RequestContext,
  guardName?: string,
): Promise<RegisterResult> {
  if (authConfig.accounts.registration === 'closed') return { ok: false, closed: true }
  const field = tooLong(data)
  if (field) throw new AuthValidationError(`${field}: at most ${ACCOUNT_LIMITS[field]} characters`, field)

  // Dois limites por endereço: o de contas criadas e um maior de tentativas, que consultam o provider.
  const rateLimiter = getRateLimiter()
  const { registrationsPerHour } = authConfig.rateLimit
  const attemptsKey = `register-attempts|${context.ip}`
  if ((await rateLimiter.hit(attemptsKey, 3600)) > registrationsPerHour * ATTEMPTS_PER_REGISTRATION) {
    return { ok: false, retryAfter: await rateLimiter.availableIn(attemptsKey) }
  }

  const provider = accountsProvider()
  const email = normalizeEmail(data.email)
  if ((await provider.retrieveByCredentials({ email })) || (await isEmailReserved(email))) return { ok: false }

  // Reserva a vaga antes de criar, para cadastros simultâneos não passarem do limite, e devolve se não criou.
  const createdKey = `register|${context.ip}`
  let user: Authenticatable | null = null
  try {
    if ((await rateLimiter.hit(createdKey, 3600)) > registrationsPerHour) {
      return { ok: false, retryAfter: await rateLimiter.availableIn(createdKey) }
    }
    user = await provider.createUser({ ...data, email })
  } catch (error) {
    // Outro cadastro com o mesmo e-mail terminou enquanto este gerava o hash da senha.
    if (!(error instanceof AuthValidationError)) throw error
    return { ok: false }
  } finally {
    if (!user) await rateLimiter.release(createdKey)
  }
  const guard = getAuthManager().freshGuard(guardName, context)
  await guard.login(user)
  return { ok: true, user, guard }
}
