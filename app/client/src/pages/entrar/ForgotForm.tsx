'use client'
import { useActionState } from 'react'
import { RscLink } from '../../framework/RscLink'
import { askPasswordReset, type LoginState } from './actions'
import { Answer, EmailField, SubmitButton } from './Fields'

const NO_STATE: LoginState = {}

export function ForgotForm() {
  const [state, action] = useActionState(askPasswordReset, NO_STATE)
  return (
    <form action={action} className="mt-6 max-w-sm space-y-3" aria-label="Esqueci a senha">
      <EmailField defaultValue={state.email} />
      <Answer {...state} />
      <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
        <SubmitButton>Enviar link</SubmitButton>
        <RscLink href="/entrar" className="text-sm text-gray-400 underline hover:text-white">
          Voltar
        </RscLink>
      </div>
    </form>
  )
}
