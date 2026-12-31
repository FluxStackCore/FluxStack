'use client'
import { useActionState, useState } from 'react'
import { createT } from '@client/src/framework/translate'
import type { TextsOf } from '../../../messages'
import type { send as sendAction } from './actions'

export function ContactForm({ texts, send }: { texts: TextsOf<'contato'>; send: typeof sendAction }) {
  const t = createT(texts)
  const [answer, action] = useActionState(send, '')
  const [count, setCount] = useState(0)
  return (
    <form action={action}>
      <input name="nome" aria-label={t('nome')} />
      <button type="submit">{t('enviar')}</button>
      <button type="button" data-contador="" onClick={() => setCount(count + 1)}>
        {t('clicado', { count })}
      </button>
      <output>{answer}</output>
    </form>
  )
}
