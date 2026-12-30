'use server'
import { parseInput, t } from '@server/action'
import { ACCOUNT_LIMITS, actionGuard, login, register } from '@server/auth/action'
import { redirect } from '../../framework/control-flow'

export interface LoginState {
  error?: string
  email?: string
}

const Login = t.Object({
  email: t.String({ format: 'email', maxLength: ACCOUNT_LIMITS.email, error: 'Informe um e-mail válido.' }),
  password: t.String({ minLength: 6, maxLength: ACCOUNT_LIMITS.password, error: 'A senha tem de 6 a 72 letras.' }),
})
const NewAccount = t.Object({
  ...Login.properties,
  name: t.String({ pattern: '\\S', maxLength: ACCOUNT_LIMITS.name, error: 'Informe seu nome para criar a conta.' }),
})

const tooMany = (seconds: number) =>
  `Muitas tentativas. Tente de novo em ${seconds < 120 ? `${seconds} segundos` : `${Math.ceil(seconds / 60)} minutos`}.`
const firstOf = (errors: Record<string, string>) => Object.values(errors)[0] ?? 'Dados inválidos.'

export async function signIn(_state: LoginState, form: FormData): Promise<LoginState> {
  const input = parseInput(Login, form)
  if (!input.ok) return { error: firstOf(input.errors) }
  const result = await login(input.data)
  if (result.ok) redirect('/blog')
  return {
    email: input.data.email,
    error: result.retryAfter === undefined ? 'E-mail ou senha incorretos.' : tooMany(result.retryAfter),
  }
}

export async function signUp(_state: LoginState, form: FormData): Promise<LoginState> {
  const input = parseInput(NewAccount, form)
  if (!input.ok) return { error: firstOf(input.errors) }
  const result = await register(input.data)
  if (result.ok) redirect('/blog')
  return {
    email: input.data.email,
    error: result.retryAfter === undefined ? 'Este e-mail já está em uso.' : tooMany(result.retryAfter),
  }
}

export async function signOut(): Promise<void> {
  await actionGuard().logout()
  redirect('/')
}
