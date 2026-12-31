// FluxStack: app/client/src/pages/produtos/RenameForm.tsx
'use client'
import { useActionState } from 'react'
import { rename } from './actions'

export function RenameForm({ id }: { id: string }) {
  const [state, action, pending] = useActionState(rename, {})
  return (
    <form action={action}>
      <input type="hidden" name="id" value={id} />
      <input name="name" aria-label="Nome" />
      <button disabled={pending}>Renomear</button>
      {state.error && <p role="alert">{state.error}</p>}
    </form>
  )
}
