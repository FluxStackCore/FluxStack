'use client'
// O HTML do servidor já traz os campos, então dá para digitar antes de o JS
// chegar. O React hidrata sem avisar ninguém desse texto e o apaga no render
// seguinte; aqui ele vira um evento `input` normal, que cai no onChange do campo.
import { useLayoutEffect, useRef, type ReactNode } from 'react'

type TextField = HTMLInputElement | HTMLTextAreaElement
const NOT_TEXT = new Set(['checkbox', 'radio', 'file', 'hidden'])

function replay(field: TextField): void {
  const typed = field.value
  if (typed === field.defaultValue || NOT_TEXT.has(field.type)) return
  // O React ignora o evento se o valor for o último que ele viu: o setter do
  // elemento é o dele; o do protótipo muda o campo sem ele saber.
  field.value = field.defaultValue
  const setter = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(field), 'value')?.set
  setter?.call(field, typed)
  field.dispatchEvent(new Event('input', { bubbles: true }))
}

export function KeepTyped({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLSlotElement>(null)
  useLayoutEffect(() => {
    ref.current?.querySelectorAll<TextField>('input, textarea').forEach(replay)
  }, [])
  // Fora de um web component, <slot> é só um elemento que não desenha caixa: nem classe, nem `style`, que a CSP pode proibir.
  return <slot ref={ref}>{children}</slot>
}
