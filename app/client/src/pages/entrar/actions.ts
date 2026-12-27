'use server'
import { parseInput, t } from '@server/action'
import { attemptLogin, registerUser } from '@server/auth/accounts'
import { actionContext, actionGuard } from '@server/auth/action'
import { redirect } from '../../framework/control-flow'

export interface LoginState {
  error?: string
  email?: string
}

const Login = t.Object({
  email: t.String({ format: 'email', maxLength: 200, error: 'Informe um e-mail válido.' }),
  password: t.String({ minLength: 6, maxLength: 72, error: 'A senha tem de 6 a 72 letras.' }),
})
const NewAccount = t.Object({
  ...Login.properties,
  name: t.String({ pattern: '\\S', maxLength: 80, error: 'Informe seu nome para criar a conta.' }),
})

const firstOf = (errors: Record<string, string>) => Object.values(errors)[0] ?? 'Dados inválidos.'

export async function signIn(_state: LoginState, form: FormData): Promise<LoginState> {
  const input = parseInput(Login, form)
  if (!input.ok) return { error: firstOf(input.errors) }
  const login = await attemptLogin(input.data, actionContext())
  if (login.ok) redirect('/blog')
  return {
    email: input.data.email,
    error:
      login.retryAfter === undefined
        ? 'E-mail ou senha incorretos.'
        : `Muitas tentativas. Tente de novo em ${login.retryAfter} segundos.`,
  }
}

export async function signUp(_state: LoginState, form: FormData): Promise<LoginState> {
  const input = parseInput(NewAccount, form)
  if (!input.ok) return { error: firstOf(input.errors) }
  const user = await registerUser(input.data, actionContext())
  if (!user) return { error: 'Este e-mail já está em uso.', email: input.data.email }
  redirect('/blog')
}

export async function signOut(): Promise<void> {
  await actionGuard().logout()
  redirect('/')
}
