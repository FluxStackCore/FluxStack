'use client'
// O formulário recebe a ação direto, sem função em volta: assim ele também funciona
// antes de o JavaScript carregar, ou sem ele.
import { useActionState } from 'react'
import { useFormStatus } from 'react-dom'
import { RscLink } from '../../framework/RscLink'
import { addComment, type CommentState } from './actions'

const NO_STATE: CommentState = {}

export function CommentForm({ slug }: { slug: string }) {
  const [state, action] = useActionState(addComment, NO_STATE)
  return (
    <form action={action} className="mt-4 space-y-3">
      <Sending />
      <input type="hidden" name="slug" value={slug} />
      <textarea
        name="text"
        required
        maxLength={500}
        rows={3}
        aria-label="Comentário"
        defaultValue={state.text}
        className="w-full resize-none input-theme"
      />
      {state.error && (
        <p role="alert" className="text-sm text-red-400">
          {state.error}{' '}
          {state.needsLogin && (
            <RscLink href="/entrar" className="underline">
              Entrar
            </RscLink>
          )}
        </p>
      )}
      <SubmitButton />
    </form>
  )
}

/** O comentário aparece na hora, enquanto o servidor não confirma. */
function Sending() {
  const { data } = useFormStatus()
  const text = data?.get('text')
  return typeof text === 'string' ? <p className="text-gray-500">{text} (enviando)</p> : null
}

function SubmitButton() {
  const { pending } = useFormStatus()
  return (
    <button
      disabled={pending}
      className="h-10 rounded-lg bg-white px-5 text-sm font-semibold text-black disabled:opacity-60"
    >
      Comentar
    </button>
  )
}
