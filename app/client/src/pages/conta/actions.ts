'use server'
import { parseInput, t } from '@server/action'
import {
  ACCOUNT_LIMITS,
  changeOwnPassword,
  checkPassword,
  currentUser,
  requestEmailVerification,
} from '@server/auth/action'
import { redirect } from '../../framework/control-flow'
import { askEmail, firstOf, tooMany } from '../entrar/answers'

export interface AccountState {
  error?: string
  notice?: string
  email?: string
}

const CurrentPassword = t.String({
  minLength: 1,
  maxLength: ACCOUNT_LIMITS.password,
  error: 'Informe a senha atual.',
})
const NewEmail = t.Object({
  email: t.String({ format: 'email', maxLength: ACCOUNT_LIMITS.email, error: 'Informe um e-mail válido.' }),
  password: CurrentPassword,
})
const NewPassword = t.Object({
  current: CurrentPassword,
  password: t.String({
    minLength: ACCOUNT_LIMITS.passwordMin,
    maxLength: ACCOUNT_LIMITS.password,
    error: 'A senha nova tem de 6 a 72 letras.',
  }),
  repeated: t.String(),
})

const refusal = ({ retryAfter }: { retryAfter?: number }) =>
  retryAfter === undefined ? 'Senha incorreta.' : tooMany(retryAfter)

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

  const check = await checkPassword(user, password)
  if (!check.ok) return { email, error: refusal(check) }
  const notice = `Enviamos um link para ${email}. Até você abrir, vale o e-mail de antes.`
  return askEmail(() => requestEmailVerification(user, email), notice)
}

export async function changePassword(_state: AccountState, form: FormData): Promise<AccountState> {
  if (!(await currentUser())) redirect('/entrar')
  const input = parseInput(NewPassword, form)
  if (!input.ok) return { error: firstOf(input.errors) }
  const { current, password, repeated } = input.data
  if (password !== repeated) return { error: 'As duas senhas novas não são iguais.' }
  const result = await changeOwnPassword(current, password)
  if (!result.ok) return { error: refusal(result) }
  return { notice: 'Senha trocada. Quem estava na sua conta em outros aparelhos saiu.' }
}
