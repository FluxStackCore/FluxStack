/**
 * Login dentro de uma Server Action, com os mesmos guards das rotas.
 *
 *   const user = await currentUser()
 *   if (!user) redirect('/entrar')
 */
import { actionRequest } from '@core/plugins/built-in/rsc/action-context'
import type { Authenticatable, Guard, RequestContext } from './contracts'
import { getAuthManager } from './index'

/** A requisição da ação no formato que o auth usa (`attemptLogin`, `registerUser`). */
export function actionContext(): RequestContext {
  const { cookies, headers, ip } = actionRequest()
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

/** Guard desta requisição: `attempt()`, `login()`, `logout()`, `user()`. */
export function actionGuard(name?: string): Guard {
  return getAuthManager().freshGuard(name, actionContext())
}

/** Quem está logado, ou null. Confira em TODA ação que exige login: ela é um endpoint público. */
export function currentUser(): Promise<Authenticatable | null> {
  return actionGuard().user()
}
