/** A senha de quem está logado: conferir a atual e trocar. As rotas e as Server Actions passam por aqui. */
import { assertNewPassword, accountUpdater } from './accounts'
import { notifyPasswordChanged } from './accountEmails'
import type { Authenticatable } from './contracts'
import { getRateLimiter } from './index'
import { enter, type Visitor } from './knownDevice'
import { accountChanged } from './live'
import { passwordMark } from './passwordMark'

const TRIES_PER_MINUTE = 5

export type PasswordCheck =
  | { ok: true }
  /** `retryAfter`: segundos até poder tentar de novo, se passou do limite. Sem ele, a senha está errada. */
  | { ok: false; retryAfter?: number }

/**
 * Confere a senha antes de algo sensível: com a sessão aberta num aparelho alheio, só quem a sabe segue. O limite é da
 * conta, e não do IP: quem tenta adivinhar já está dentro dela.
 */
export async function checkPassword(user: Authenticatable, password: string): Promise<PasswordCheck> {
  const key = `password-check|${user.getAuthId()}`
  // Conta antes de conferir, como no login: tentativas simultâneas passariam todas.
  if ((await getRateLimiter().hit(key, 60)) > TRIES_PER_MINUTE) {
    return { ok: false, retryAfter: await getRateLimiter().availableIn(key) }
  }
  if (!(await accountUpdater().validateCredentials(user, { password }))) return { ok: false }
  await getRateLimiter().clear(key)
  return { ok: true }
}

/**
 * Troca a senha de quem está em `visitor`. As outras sessões e tokens da pessoa deixam de valer. A dela continua, com outro
 * id (ou token): uma cópia roubada do cookie também cai.
 */
export async function changeOwnPassword(visitor: Visitor, current: string, password: string): Promise<PasswordCheck> {
  assertNewPassword(password)
  const user = await visitor.guard.user()
  if (!user) return { ok: false }
  const mark = passwordMark(user)
  const check = await checkPassword(user, current)
  if (!check.ok) return check
  // Enquanto conferia, um link de "esqueci a senha" pode ter trocado: vale a que ele pôs. Na memória, `user` já é a nova.
  if (passwordMark(user) !== mark || !(await accountUpdater().updateAccount(user, { password }))) return { ok: false }
  const updated = await accountUpdater().retrieveById(user.getAuthId())
  if (!updated) return { ok: false }
  await enter(visitor, updated)
  await accountChanged(updated.getAuthId())
  await notifyPasswordChanged(updated)
  return { ok: true }
}
