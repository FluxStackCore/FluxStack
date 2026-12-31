'use client'
import { useActionState } from 'react'
import { Answer, EmailField, PasswordField, SubmitButton } from '../entrar/Fields'
import { askConfirmation, changeEmail, type AccountState } from './actions'

const NO_STATE: AccountState = {}

export function ConfirmEmail() {
  const [state, action] = useActionState(askConfirmation, NO_STATE)
  return (
    <form action={action} className="mt-6 space-y-3" aria-label="Confirmar e-mail">
      <Answer {...state} />
      <SubmitButton>Enviar link de confirmação</SubmitButton>
    </form>
  )
}

export function ChangeEmail() {
  const [state, action] = useActionState(changeEmail, NO_STATE)
  return (
    <form action={action} className="mt-10 max-w-sm space-y-3" aria-label="Trocar o e-mail">
      <h2 className="text-lg font-semibold text-white">Trocar o e-mail</h2>
      <p className="text-sm text-gray-400">O novo só passa a valer depois que você abrir o link que vai chegar nele.</p>
      <EmailField label="E-mail novo" defaultValue={state.email} />
      <PasswordField label="Senha atual" autoComplete="current-password" />
      <Answer {...state} />
      <SubmitButton secondary>Trocar o e-mail</SubmitButton>
    </form>
  )
}
