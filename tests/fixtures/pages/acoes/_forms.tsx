'use client'
import { useActionState, useOptimistic, useState, useTransition } from 'react'
import { useFormStatus } from 'react-dom'
import { add, echo, explode, unserializable, vanish, whoAmI, type AddState } from './_actions'

function Send() {
  const { pending } = useFormStatus()
  return <button data-testid="enviar">{pending ? 'enviando' : 'enviar'}</button>
}

export function AddForm({ items }: { items: string[] }) {
  const [state, action] = useActionState(add, { added: 0 } satisfies AddState)
  const [shown, showSoon] = useOptimistic(items, (list, item: string) => [...list, `${item} (enviando)`])
  return (
    <form
      action={(form) => {
        showSoon(String(form.get('item')))
        return action(form)
      }}
    >
      <ItemFields state={state} items={shown} />
    </form>
  )
}

/** Sem função em volta: funciona também antes de o JavaScript carregar. */
export function PlainForm() {
  const [state, action] = useActionState(add, { added: 0 } satisfies AddState)
  return (
    <form action={action} data-testid="simples">
      <ItemFields state={state} name="simples" />
    </form>
  )
}

function ItemFields({ state, items, name = 'otimista' }: { state: AddState; items?: string[]; name?: string }) {
  return (
    <>
      <input name="item" aria-label={`item ${name}`} />
      <input name="wait" aria-label={`espera ${name}`} />
      <Send />
      <output data-testid={`estado-${name}`}>{state.error ?? `adicionados: ${state.added}`}</output>
      {items && (
        <ul data-testid="itens">
          {items.map((item, i) => (
            <li key={i}>{item}</li>
          ))}
        </ul>
      )}
    </>
  )
}

const CALLS = { vanish, whoAmI, unserializable, explode, echo: () => echo(new Map([['a', new Date(0)]])) }

export function Calls() {
  const [result, setResult] = useState('nada')
  const [pending, start] = useTransition()
  const call = (run: () => Promise<unknown>) =>
    start(async () => {
      try {
        const value = await run()
        setResult(value instanceof Map ? `Map ${String((value.get('a') as Date).getTime())}` : String(value))
      } catch (error) {
        setResult(`erro: ${error instanceof Error ? error.message : String(error)}`)
      }
    })
  return (
    <div>
      {Object.entries(CALLS).map(([name, run]) => (
        <button key={name} onClick={() => call(run)}>
          {name}
        </button>
      ))}
      <output data-testid="resultado">{pending ? '...' : result}</output>
    </div>
  )
}
