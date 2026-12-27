'use client'
import { useActionState } from 'react'
import { useSessionUser } from '../../hooks/useSessionUser'
import { signIn, signUp, type LoginState } from './actions'

const NO_STATE: LoginState = {}
const input = 'w-full input-theme'
const button = 'h-10 rounded-lg px-5 text-sm font-semibold disabled:opacity-60'

export function LoginForm() {
  const [login, enter, entering] = useActionState(signIn, NO_STATE)
  const [account, create, creating] = useActionState(signUp, NO_STATE)
  const pending = entering || creating
  const user = useSessionUser()
  if (user) return <p className="mt-6 text-gray-300">Você entrou como {user.name}.</p>
  return (
    <div className="mt-6 grid gap-8 sm:grid-cols-2">
      <form action={enter} className="space-y-3" aria-label="Entrar">
        <h2 className="text-lg font-semibold text-white">Já tenho conta</h2>
        <Credentials state={login} autoComplete="current-password" />
        <button disabled={pending} className={`${button} bg-white text-black`}>
          Entrar
        </button>
      </form>
      <form action={create} className="space-y-3" aria-label="Criar conta">
        <h2 className="text-lg font-semibold text-white">Criar conta</h2>
        <input
          name="name"
          required
          maxLength={80}
          placeholder="Nome"
          aria-label="Nome"
          autoComplete="name"
          className={input}
        />
        <Credentials state={account} autoComplete="new-password" />
        <button disabled={pending} className={`${button} border border-white/20 text-white`}>
          Criar conta
        </button>
      </form>
    </div>
  )
}

function Credentials({ state, autoComplete }: { state: LoginState; autoComplete: string }) {
  return (
    <>
      <input
        name="email"
        type="email"
        required
        placeholder="E-mail"
        aria-label="E-mail"
        autoComplete="email"
        defaultValue={state.email}
        className={input}
      />
      <input
        name="password"
        type="password"
        required
        minLength={6}
        maxLength={72}
        placeholder="Senha"
        aria-label="Senha"
        autoComplete={autoComplete}
        className={input}
      />
      {state.error && (
        <p role="alert" className="text-sm text-red-400">
          {state.error}
        </p>
      )}
    </>
  )
}
