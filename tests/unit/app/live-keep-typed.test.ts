// @vitest-environment jsdom
// Texto digitado no HTML do servidor, antes de o React assumir a página.
import { createElement, useState, type ChangeEvent } from 'react'
import { hydrateRoot, type Root } from 'react-dom/client'
import { renderToString } from 'react-dom/server'
import { act } from '@testing-library/react'
import { expect, it } from 'vitest'
import { KeepTyped } from '@core/client/framework/KeepTyped'

function Form() {
  const [name, setName] = useState('')
  const [bio, setBio] = useState('')
  return createElement(
    'div',
    null,
    createElement('input', { value: name, onChange: (e) => setName(e.target.value) }),
    createElement('textarea', {
      value: bio,
      onChange: (e: ChangeEvent<HTMLTextAreaElement>) => setBio(e.target.value),
    }),
    createElement('input', { type: 'checkbox' }),
    createElement('p', null, `${name}|${bio}`),
  )
}

it('chega ao estado do componente', () => {
  const page = () => createElement(KeepTyped, null, createElement(Form))
  const container = document.body.appendChild(document.createElement('div'))
  container.innerHTML = renderToString(page())
  const input = container.querySelector('input')!
  const textarea = container.querySelector('textarea')!
  input.value = 'ana'
  textarea.value = 'oi'
  let root!: Root
  act(() => {
    root = hydrateRoot(container, page())
  })
  expect(container.querySelector('p')!.textContent).toBe('ana|oi')
  expect([input.value, textarea.value]).toEqual(['ana', 'oi'])
  act(() => root.unmount())
})
