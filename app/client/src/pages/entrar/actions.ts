'use server'
import { parseInput, t } from '@server/action'
import {
  ACCOUNT_LIMITS,
  actionGuard,
  canSendEmails,
  login,
  register,
  requestEmailVerification,
  requestPasswordReset,
  resetPassword,
  undoEmailChange,
  verifyEmail,
} from '@server/auth/action'
import { after } from '@server/background'
import { redirect } from '../../framework/control-flow'
import { askEmail, firstOf, loginRefused, tooMany } from './answers'

export interface LoginState {
  error?: string
  notice?: string
  email?: string
}

const Email = t.String({ format: 'email', maxLength: ACCOUNT_LIMITS.email, error: 'Informe um e-mail válido.' })
const Password = t.String({
  minLength: ACCOUNT_LIMITS.passwordMin,
  maxLength: ACCOUNT_LIMITS.password,
  error: 'A senha tem de 6 a 72 letras.',
})
const Token = t.String({ maxLength: 200 })
const Login = t.Object({ email: Email, password: Password })
const NewAccount = t.Object({
  ...Login.properties,
  name: t.String({ pattern: '\\S', maxLength: ACCOUNT_LIMITS.name, error: 'Informe seu nome para criar a conta.' }),
})

export async function signIn(_state: LoginState, form: FormData): Promise<LoginState> {
  const input = parseInput(Login, form)
  if (!input.ok) return { error: firstOf(input.errors) }
  const result = await login(input.data)
  if (result.ok) redirect('/blog')
  return {
    email: input.data.email,
    error: result.retryAfter === undefined ? 'E-mail ou senha incorretos.' : loginRefused(result.retryAfter),
  }
}

export async function signUp(_state: LoginState, form: FormData): Promise<LoginState> {
  const input = parseInput(NewAccount, form)
  if (!input.ok) return { error: firstOf(input.errors) }
  const result = await register(input.data)
  if (result.ok) {
    if (canSendEmails()) after(() => requestEmailVerification(result.user))
    redirect('/blog')
  }
  if (result.closed) return { error: 'Este site não está aceitando contas novas.' }
  return {
    email: input.data.email,
    error: result.retryAfter === undefined ? 'Este e-mail já está em uso.' : tooMany(result.retryAfter),
  }
}

export async function signOut(): Promise<void> {
  await actionGuard().logout()
  redirect('/')
}

export async function askPasswordReset(_state: LoginState, form: FormData): Promise<LoginState> {
  const input = parseInput(t.Object({ email: Email }), form)
  if (!input.ok) return { error: firstOf(input.errors) }
  const { email } = input.data
  // A mesma resposta com ou sem conta: a tela não pode dizer quem está cadastrado.
  const notice = `Se houver uma conta com ${email}, o link chega em instantes e vale por 1 hora. Não chegou? Olhe no spam.`
  return { email, ...(await askEmail(() => requestPasswordReset(email), notice)) }
}

export async function saveNewPassword(_state: LoginState, form: FormData): Promise<LoginState> {
  const input = parseInput(t.Object({ token: Token, password: Password, repeated: t.String() }), form)
  if (!input.ok) return { error: firstOf(input.errors) }
  const { token, password, repeated } = input.data
  if (password !== repeated) return { error: 'As duas senhas não são iguais.' }
  if (await resetPassword(token, password)) redirect('/entrar/nova-senha?feito')
  return { error: 'Este link venceu ou já foi usado. Peça outro.' }
}

export async function confirmEmail(_state: LoginState, form: FormData): Promise<LoginState> {
  const input = parseInput(t.Object({ token: Token }), form)
  if (!input.ok) return { error: firstOf(input.errors) }
  const result = await verifyEmail(input.data.token)
  if (result.ok) redirect('/entrar/confirmar-email?feito')
  return {
    error:
      result.reason === 'taken' ? 'Outra conta já usa este e-mail.' : 'Este link venceu ou já foi usado. Peça outro.',
  }
}

export async function undoEmail(_state: LoginState, form: FormData): Promise<LoginState> {
  const input = parseInput(t.Object({ token: Token }), form)
  if (!input.ok) return { error: firstOf(input.errors) }
  const result = await undoEmailChange(input.data.token)
  if (result.ok) redirect(`/entrar/nova-senha?token=${result.resetToken}`)
  return {
    error: result.reason === 'taken' ? 'Outra conta já usa este e-mail.' : 'Este link venceu ou já foi usado.',
  }
}
