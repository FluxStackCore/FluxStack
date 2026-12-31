'use client'
import { useActionState } from 'react'
import { saveNewPassword, type LoginState } from './actions'
import { Answer, PasswordField, SubmitButton } from './Fields'

const NO_STATE: LoginState = {}

export function NewPasswordForm({ token }: { token: string }) {
  const [state, action] = useActionState(saveNewPassword, NO_STATE)
  return (
    <form action={action} className="mt-6 max-w-sm space-y-3" aria-label="Criar senha nova">
      <input type="hidden" name="token" value={token} />
      <PasswordField label="Senha nova" autoComplete="new-password" />
      <PasswordField name="repeated" label="Repita a senha nova" autoComplete="new-password" />
      <Answer {...state} />
      <SubmitButton>Trocar a senha</SubmitButton>
    </form>
  )
}
