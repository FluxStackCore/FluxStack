'use server'
import { parseInput, t } from '@server/action'
import { getRateLimiter } from '@server/auth'
import { ACCOUNT_LIMITS, actionGuard, currentUser, requestEmailVerification } from '@server/auth/action'
import { redirect } from '../../framework/control-flow'
import { askEmail, firstOf, tooMany } from '../entrar/answers'

export interface AccountState {
  error?: string
  notice?: string
  email?: string
}

const PASSWORD_TRIES_PER_MINUTE = 5

const NewEmail = t.Object({
  email: t.String({ format: 'email', maxLength: ACCOUNT_LIMITS.email, error: 'Informe um e-mail válido.' }),
  password: t.String({ minLength: 1, maxLength: ACCOUNT_LIMITS.password, error: 'Informe a senha atual.' }),
})

export async function askConfirmation(): Promise<AccountState> {
  const user = await currentUser()
  if (!user) redirect('/entrar')
  return askEmail(
    () => requestEmailVerification(user),
    'Link enviado. Ele vale por 24 horas. Não chegou? Olhe no spam.',
  )
}

export async function changeEmail(_state: AccountState, form: FormData): Promise<AccountState> {
  const user = await currentUser()
  if (!user) redirect('/entrar')
  const input = parseInput(NewEmail, form)
  if (!input.ok) return { error: firstOf(input.errors) }
  const { email, password } = input.data

  // Com a sessão aberta num aparelho alheio, só quem sabe a senha leva a conta para outro e-mail.
  const key = `password-check|${user.getAuthId()}`
  if ((await getRateLimiter().hit(key, 60)) > PASSWORD_TRIES_PER_MINUTE) {
    return { email, error: tooMany(await getRateLimiter().availableIn(key)) }
  }
  if (!(await actionGuard().validate({ email: user.toJSON().email, password }))) {
    return { email, error: 'Senha incorreta.' }
  }
  const notice = `Enviamos um link para ${email}. Até você abrir, vale o e-mail de antes.`
  return askEmail(() => requestEmailVerification(user, email), notice)
}
