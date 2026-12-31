/**
 * Testar uma Server Action, com ou sem alguém logado:
 *
 *   const { value } = await runAction(addComment, { user: { email: 'ana@exemplo.com' }, args: [{}, form] })
 *
 * Guia: https://github.com/FluxStackCore/FluxStack/blob/main/LLMD/resources/server-actions.md#testar
 */
import { runInAction, type ActionOutcome, type TestRequest } from '@core/testing/action'
import { getAuthManager, initAuth, type AuthManager } from './auth'
import { ACTION_GUARD, actionGuard } from './auth/action'

export interface TestUser {
  email: string
  name?: string
  password?: string
}

interface Options<Args> extends TestRequest {
  /** Quem chama a ação. A conta é criada na primeira vez; sem `user`, ninguém está logado. */
  user?: TestUser
  args: Args
}

/** Contas e sessões na memória, a não ser que o teste já tenha chamado `initAuth()` com outras. */
function authManager(): AuthManager {
  try {
    return getAuthManager()
  } catch {
    return initAuth().authManager
  }
}

async function enter({ email, name = 'Pessoa de teste', password = 'senha-de-teste' }: TestUser): Promise<void> {
  const manager = authManager()
  const accounts = manager.getProvider(manager.getConfig().guards[ACTION_GUARD]?.provider ?? 'users')
  if (!accounts) throw new Error('runAction: não há onde criar a conta de teste (initAuth sem provider)')
  // Direto na conta, sem as rotas: o limite de cadastros por hora não vale para testes.
  const user =
    (await accounts.retrieveByCredentials({ email })) ?? (await accounts.createUser({ name, email, password }))
  await actionGuard().login(user)
}

/** Roda a ação e diz como ela terminou: `value`, `redirect` ou `notFound`. */
export function runAction<Args extends unknown[], T>(
  action: (...args: Args) => T,
  ...[options]: Args extends [] ? [Partial<Options<Args>>?] : [Options<Args>]
): Promise<ActionOutcome<Awaited<T>>> {
  authManager()
  const { user, args, ...request } = options ?? {}
  return runInAction(async () => {
    if (user) await enter(user)
    return await action(...((args ?? []) as Args))
  }, request)
}
