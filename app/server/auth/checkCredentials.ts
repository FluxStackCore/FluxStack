import { reportError } from '@core/server/monitoring'
import type { Authenticatable, UserProvider } from './contracts'
import { Hash } from './HashManager'

/**
 * De quem são o e-mail e a senha, ou null: o passo comum aos guards antes de abrir a sessão ou o token. O tempo não diz se a
 * conta existe, e a senha certa de um hash antigo (custo ou algoritmo de antes) ganha o hash de agora.
 */
export async function checkCredentials(
  provider: UserProvider,
  credentials: Record<string, unknown>,
): Promise<Authenticatable | null> {
  const user = await provider.retrieveByCredentials(credentials)
  if (!user) {
    await Hash.checkNothing(String(credentials.password ?? ''))
    return null
  }
  if (!(await provider.validateCredentials(user, credentials))) {
    await Hash.spendRest(user.getAuthPassword())
    return null
  }
  if (!Hash.needsRehash(user.getAuthPassword())) return user
  try {
    const saved = await provider.updateAccount?.(user, { password: String(credentials.password) })
    // Quem entra leva a conta com o hash novo: a sessão guarda uma marca dele.
    return (saved && (await provider.retrieveById(user.getAuthId()))) || user
  } catch (error) {
    // Fica para o próximo login: a senha está certa.
    reportError(error, { source: 'route', name: 'login' })
    return user
  }
}
