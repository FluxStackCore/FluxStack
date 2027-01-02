// @vitest-environment jsdom
// O servidor do dev religou e a página recarregou: o que foi digitado volta.
import { beforeEach, expect, it, vi } from 'vitest'
import { keepTypedOnRestart } from '@core/client/framework/dev-typed'

const events = new Map<string, () => void>()
const hot = { on: (event: string, run: () => void) => void events.set(event, run) }
const FORM = `<input name="nome"><textarea name="texto">antes</textarea><input name="aceito" type="checkbox">
  <select name="cor"><option>azul</option><option>verde</option></select><input name="senha" type="password"><input name="intacto" value="do servidor">`

/** A página como o React a deixa depois de hidratar. */
const load = (html = FORM) => {
  document.body.innerHTML = html
  for (const field of document.querySelectorAll('input, textarea, select')) Object.assign(field, { __reactFiber$x: {} })
  keepTypedOnRestart(hot)
}
const field = (name: string) => document.querySelector<HTMLInputElement>(`[name=${name}]`)!
const type = (name: string, value: string) => {
  field(name).value = value
  field(name).dispatchEvent(new Event('input', { bubbles: true }))
}
const values = () =>
  [...document.querySelectorAll<HTMLInputElement>('input, textarea, select')].map((one) =>
    one.type === 'checkbox' ? one.checked : one.value,
  )
const leave = () => window.dispatchEvent(new Event('pagehide'))

beforeEach(() => {
  sessionStorage.clear()
  events.clear()
  vi.useFakeTimers()
  load()
  events.get('vite:ws:connect')?.()
  type('nome', 'Ana')
  type('texto', 'comprido')
  type('senha', 'segredo')
  field('aceito').click()
  type('cor', 'verde')
})

it('o Vite recarregou: voltam os campos mexidos, menos a senha, que nem é guardada', () => {
  events.get('vite:ws:disconnect')?.()
  type('nome', 'Ana Maria') // continua digitando enquanto o servidor religa
  leave()
  expect(JSON.stringify(sessionStorage)).not.toContain('segredo')
  load(FORM.replace('do servidor', 'mudou'))
  expect(values()).toEqual(['Ana Maria', 'comprido', true, 'verde', '', 'mudou'])
  load()
  expect(field('nome').value).toBe('') // uma vez só
})

it('a pessoa recarregou: a página vem limpa', () => {
  leave()
  load()
  expect(field('nome').value).toBe('')
})

it('a mudança trocou os campos de lugar: nada volta no campo errado', () => {
  events.get('vite:beforeFullReload')?.()
  leave()
  load('<input name="outro"><input name="nome">')
  vi.advanceTimersByTime(6000)
  expect(values()).toEqual(['', ''])
})
