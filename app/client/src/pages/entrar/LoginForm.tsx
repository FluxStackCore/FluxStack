'use client'
import { useActionState } from 'react'
import { RscLink } from '../../framework/RscLink'
import { useSessionUser } from '../../hooks/useSessionUser'
import { signIn, signUp, type LoginState } from './actions'
import { Answer, EmailField, Field, PasswordField } from './Fields'

const NO_STATE: LoginState = {}
const button = 'h-10 rounded-lg px-5 text-sm font-semibold disabled:opacity-60'
const link = 'text-sm text-gray-400 underline hover:text-white'

/** `canRegister`: o site aceita contas novas (AUTH_REGISTRATION). */
export function LoginForm({ canRegister }: { canRegister: boolean }) {
  const [login, enter, entering] = useActionState(signIn, NO_STATE)
  const [account, create, creating] = useActionState(signUp, NO_STATE)
  const pending = entering || creating
  const user = useSessionUser()
  if (user) {
    return (
      <p className="mt-6 text-gray-300">
        Você entrou como {user.name}.{' '}
        <RscLink href="/conta" className={link}>
          Minha conta
        </RscLink>
      </p>
    )
  }
  return (
    <div className="mt-6 grid gap-8 sm:grid-cols-2">
      <form action={enter} className="space-y-3" aria-label="Entrar">
        <h2 className="text-lg font-semibold text-white">Já tenho conta</h2>
        <EmailField defaultValue={login.email} />
        <PasswordField autoComplete="current-password" />
        <Answer error={login.error} />
        <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
          <button disabled={pending} className={`${button} bg-white text-black`}>
            Entrar
          </button>
          <RscLink href="/entrar/esqueci" className={link}>
            Esqueci a senha
          </RscLink>
        </div>
      </form>
      {canRegister && (
        <form action={create} className="space-y-3" aria-label="Criar conta">
          <h2 className="text-lg font-semibold text-white">Criar conta</h2>
          <Field name="name" label="Nome" maxLength={80} autoComplete="name" />
          <EmailField defaultValue={account.email} />
          <PasswordField autoComplete="new-password" />
          <Answer error={account.error} />
          <button disabled={pending} className={`${button} border border-white/20 text-white`}>
            Criar conta
          </button>
        </form>
      )}
    </div>
  )
}
