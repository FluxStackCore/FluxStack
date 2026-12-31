'use client'
import { useActionState } from 'react'
import { Answer, EmailField, PasswordField, SubmitButton } from '../entrar/Fields'
import { askConfirmation, changeEmail, changePassword, type AccountState } from './actions'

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
      <p className="text-sm text-gray-400">
        O novo só passa a valer depois que você abrir o link que vai chegar nele. O endereço de agora é avisado, e quem
        estiver na sua conta em outros aparelhos sai.
      </p>
      <EmailField label="E-mail novo" defaultValue={state.email} />
      <PasswordField label="Senha atual" autoComplete="current-password" />
      <Answer {...state} />
      <SubmitButton secondary>Trocar o e-mail</SubmitButton>
    </form>
  )
}

export function ChangePassword() {
  const [state, action] = useActionState(changePassword, NO_STATE)
  return (
    <form action={action} className="mt-10 max-w-sm space-y-3" aria-label="Trocar a senha">
      <h2 className="text-lg font-semibold text-white">Trocar a senha</h2>
      <p className="text-sm text-gray-400">Você continua aqui; quem estiver na sua conta em outros aparelhos sai.</p>
      <PasswordField name="current" label="Senha atual" minLength={1} autoComplete="current-password" />
      <PasswordField label="Senha nova" autoComplete="new-password" />
      <PasswordField name="repeated" label="Repita a senha nova" autoComplete="new-password" />
      <Answer {...state} />
      <SubmitButton secondary>Trocar a senha</SubmitButton>
    </form>
  )
}
