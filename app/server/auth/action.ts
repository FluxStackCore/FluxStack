/**
 * Login dentro de uma Server Action, com as mesmas contas e regras das rotas `/api/auth`.
 *
 *   const user = await currentUser()
 *   if (!user) redirect('/entrar')
 */
import { currentRequest } from '@core/plugins/built-in/rsc/action-context'
import { ACCOUNT_LIMITS, attemptLogin, registerUser, type LoginResult, type RegisterResult } from './accounts'
import * as emails from './accountEmails'
import { changeOwnPassword as change, type PasswordCheck } from './ownPassword'
import type { Authenticatable, Guard, RequestContext } from './contracts'
import type { Visitor } from './knownDevice'
import { getAuthManager } from './index'

export { ACCOUNT_LIMITS }
export { checkPassword } from './ownPassword'
export { canSendEmails, linkWorks, undoEmailChange } from './accountEmails'

/** A requisição da ação, ou da página por pessoa, no formato que o auth usa (guards e `accounts.ts`). */
export function actionContext(): RequestContext {
  const { cookies, headers, ip } = currentRequest()
  return {
    headers: Object.fromEntries(headers),
    cookie: new Proxy<RequestContext['cookie']>(
      {},
      {
        get(_target, name) {
          const value = typeof name === 'string' ? cookies.get(name) : undefined
          return typeof name !== 'string' || value === undefined
            ? undefined
            : { value, set: (options: Parameters<typeof cookies.set>[2]) => cookies.set(name, value, options) }
        },
      },
    ),
    setCookie: (name, value, options) => cookies.set(name, value, options),
    removeCookie: (name) => cookies.delete(name),
    ip,
  }
}

/**
 * Uma ação é chamada pela página, e o que o navegador manda de volta sozinho é o cookie.
 * Por isso aqui vale o guard `session` mesmo num app cujo padrão é `token`
 * (AUTH_DEFAULT_GUARD): com `token`, o login daria certo e ninguém ficaria logado.
 */
export const ACTION_GUARD = 'session'

/** Guard desta requisição: `login()`, `logout()`, `user()`. */
export function actionGuard(name = ACTION_GUARD): Guard {
  return getAuthManager().freshGuard(name, actionContext())
}

const visitor = (): Visitor => ({ guard: actionGuard(), context: actionContext() })

/** Entra com e-mail e senha, com limite de tentativas. */
export function login(credentials: Parameters<typeof attemptLogin>[0]): Promise<LoginResult> {
  return attemptLogin(credentials, actionContext(), ACTION_GUARD)
}

/** Cria a conta e já entra nela, com limite de contas por endereço. */
export function register(data: Parameters<typeof registerUser>[0]): Promise<RegisterResult> {
  return registerUser(data, actionContext(), ACTION_GUARD)
}

/** "Esqueci a senha": manda o link. Responde igual, exista a conta ou não. */
export function requestPasswordReset(email: string): Promise<emails.EmailRequest> {
  return emails.requestPasswordReset(email, currentRequest().ip)
}

/** Manda o link que confirma o e-mail da conta ou, com `newEmail`, o que o troca. */
export function requestEmailVerification(user: Authenticatable, newEmail?: string): Promise<emails.EmailRequest> {
  return emails.requestEmailVerification(user, currentRequest().ip, newEmail)
}

/** Troca a senha pelo link e encerra as sessões da pessoa em todos os aparelhos. `false`: o link não vale mais. */
export function resetPassword(token: string, password: string): Promise<boolean> {
  return emails.resetPassword(token, password, actionContext())
}

/** Confirma o e-mail da conta, ou passa a valer o novo: aí as outras sessões da pessoa caem, e a deste navegador fica. */
export function verifyEmail(token: string): Promise<emails.Verification> {
  return emails.verifyEmail(token, visitor())
}

/** Troca a senha de quem está logado. As outras sessões da pessoa caem, e esta continua. */
export function changeOwnPassword(current: string, password: string): Promise<PasswordCheck> {
  return change(visitor(), current, password)
}

/**
 * Quem está logado, ou null. Confira em TODA ação que exige login: ela é um endpoint público.
 * Vale também no render de uma página com `export const cache = false`; nas outras, lança.
 */
export function currentUser(): Promise<Authenticatable | null> {
  return actionGuard().user()
}
