'use client'
import { useActionState } from 'react'
import { confirmEmail, undoEmail, type LoginState } from './actions'
import { Answer, SubmitButton } from './Fields'

const NO_STATE: LoginState = {}

export function ConfirmForm({ token }: { token: string }) {
  const [state, action] = useActionState(confirmEmail, NO_STATE)
  return (
    <form action={action} className="mt-6 space-y-3" aria-label="Confirmar e-mail">
      <input type="hidden" name="token" value={token} />
      <Answer {...state} />
      <SubmitButton>Confirmar e-mail</SubmitButton>
    </form>
  )
}

export function UndoForm({ token }: { token: string }) {
  const [state, action] = useActionState(undoEmail, NO_STATE)
  return (
    <form action={action} className="mt-6 space-y-3" aria-label="Desfazer a troca de e-mail">
      <input type="hidden" name="token" value={token} />
      <Answer {...state} />
      <SubmitButton>Desfazer e criar outra senha</SubmitButton>
    </form>
  )
}
