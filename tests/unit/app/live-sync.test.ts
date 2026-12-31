// @vitest-environment jsdom
// `await $sync()` só termina quando o servidor já tem o que foi digitado.
import { createElement } from 'react'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { LiveComponent } from '@fluxstack/live'
import { LiveComponentsProvider, useLiveComponent } from '@fluxstack/live-react'
import { sleep, startLiveServer, until } from '../../utils/live-server'

const submitted: string[] = []
class Draft extends LiveComponent<{ text: string }> {
  static componentName = 'Draft'
  static defaultState = { text: '' }
  static updatableFields = ['text'] as const
  static publicActions = ['submit', 'setValue'] as const
  submit() {
    submitted.push(this.state.text)
  }
}

let ctx: Awaited<ReturnType<typeof startLiveServer>>
beforeEach(async () => {
  submitted.length = 0
  localStorage.clear()
  ctx = await startLiveServer([Draft], [])
})
afterEach(async () => {
  cleanup()
  await sleep(80)
  await ctx.server.shutdown()
})

function Form({ syncOn }: { syncOn: 'change' | 'blur' }) {
  const draft = useLiveComponent<{ text: string }, { submit: () => Promise<void> }>('Draft', { text: '' })
  const send = async () => {
    await draft.$sync()
    await draft.submit()
  }
  return createElement(
    'div',
    null,
    createElement('input', { 'aria-label': 'texto', ...draft.$field('text', { syncOn, debounce: 300 }) }),
    createElement(
      'button',
      {
        onClick: () => {
          void send()
        },
      },
      'enviar',
    ),
  )
}

it.each(['change', 'blur'] as const)('envia o que foi digitado antes do submit (syncOn: %s)', async (syncOn) => {
  render(
    createElement(LiveComponentsProvider, {
      url: 'ws://app.test/api/live/ws',
      transport: ctx.net.client,
      reconnectInterval: 20,
      children: createElement(Form, { syncOn }),
    }),
  )
  await until(() => ctx.server.registry.getStats().components === 1, 'montar')
  await act(() => sleep(50))
  fireEvent.change(screen.getByLabelText('texto'), { target: { value: 'completo' } })
  fireEvent.click(screen.getByText('enviar'))
  await until(() => submitted.length === 1, 'submit')
  expect(submitted).toEqual(['completo'])
})
