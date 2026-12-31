// @vitest-environment jsdom
// Do HTML do servidor ao componente montado: hidratar igual, depois assumir o servidor.
import { StrictMode, createElement, useSyncExternalStore, type ComponentType } from 'react'
import { hydrateRoot, type Root } from 'react-dom/client'
import { renderToString } from 'react-dom/server'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { LiveComponent } from '@fluxstack/live'
import { Live, LiveComponentsProvider } from '@fluxstack/live-react'
import { sleep, startLiveServer, until } from '../../utils/live-server'

class Note extends LiveComponent<{ owner: string; text: string }> {
  static componentName = 'Note'
  static defaultState = { owner: '', text: '' }
  static updatableFields = ['text'] as const
  static mountFields = ['owner'] as const
  static publicActions = ['setValue', 'shout'] as const
  async shout() {
    this.state.text = this.state.text.toUpperCase()
  }
}

let ctx: Awaited<ReturnType<typeof startLiveServer>>
let root: Root | undefined
beforeEach(async () => {
  localStorage.clear()
  document.body.innerHTML = ''
  ctx = await startLiveServer([Note], [])
})
afterEach(async () => {
  act(() => root?.unmount())
  root = undefined
  cleanup()
  vi.restoreAllMocks()
  await sleep(80)
  await ctx.server.shutdown()
})

type NoteProxy = ReturnType<typeof useNote>
let note: NoteProxy
const useNote = (owner: string) => Live.use(Note, { initialState: { owner } })

function NoteView({ owner = 'ana' }: { owner?: string }) {
  note = useNote(owner)
  return createElement(
    'div',
    null,
    createElement('input', { 'aria-label': 'texto', ...note.$field('text', { debounce: 10 }) }),
    createElement('p', null, `${note.$state.owner}:${note.$state.text}`),
  )
}
const page = (view: ComponentType) =>
  createElement(
    StrictMode,
    null,
    createElement(LiveComponentsProvider, {
      url: 'ws://app.test/api/live/ws',
      transport: ctx.net.client,
      reconnectInterval: 20,
      children: createElement(view),
    }),
  )
const input = () => screen.getByLabelText<HTMLInputElement>('texto')
const mounted = () => until(() => note.$componentId, 'montar')

/** Põe o HTML do servidor na página e hidrata; devolve as diferenças que o React acusou. */
function hydrate(view: ComponentType) {
  const container = document.body.appendChild(document.createElement('div'))
  container.innerHTML = renderToString(page(view))
  const mismatches: unknown[] = []
  const firstText = container.textContent
  act(() => {
    root = hydrateRoot(container, page(view), { onRecoverableError: (e) => mismatches.push(e) })
  })
  return { container, firstText, mismatches }
}

it('o estado salvo só entra depois da hidratação, sem diferença', async () => {
  const before = render(page(NoteView))
  await mounted()
  fireEvent.change(input(), { target: { value: 'salvo' } })
  await until(() => note.$state.text === 'salvo', 'sincronizar')
  await sleep(80)
  before.unmount()
  await sleep(80)

  const read = vi.spyOn(Storage.prototype, 'getItem')
  const html = renderToString(page(NoteView))
  expect(read).not.toHaveBeenCalled()
  expect(html).not.toContain('salvo')

  const { firstText, container, mismatches } = hydrate(NoteView)
  expect(container.textContent).toBe(firstText)
  await until(() => container.textContent === 'ana:salvo', 'retomar o estado salvo')
  expect(mismatches).toEqual([])
})

it('um valor que só existe no navegador entra logo após hidratar e é o que monta', async () => {
  const useOwner = () =>
    useSyncExternalStore(
      () => () => {},
      () => 'bia',
      () => '',
    )
  const { container, firstText, mismatches } = hydrate(() => createElement(NoteView, { owner: useOwner() }))
  expect(firstText).toBe(':')
  expect(container.textContent).toBe('bia:')
  await mounted()
  expect(container.textContent).toBe('bia:')
  expect(mismatches).toEqual([])
  // A identidade do estado salvo é a do valor real, não a do HTML.
  const { persistenceKey } = await import('@fluxstack/live-client')
  const name = persistenceKey({ component: 'Note', props: { owner: 'bia', text: '' } })
  expect(localStorage.getItem(`fluxstack_component_${name}`)).not.toBeNull()
})

it('antes de montar, a action recusa com NOT_CONNECTED', async () => {
  render(page(NoteView))
  expect([note.$connected, note.$ready, note.$status]).toEqual([false, false, 'connecting'])
  await expect(note.shout()).rejects.toMatchObject({ code: 'NOT_CONNECTED' })
})

it.each([
  ['com o envio já vencido', 250],
  ['com o envio ainda agendado', 0],
])('o que foi digitado antes de montar fica no campo e vai para o servidor (%s)', async (_name, wait) => {
  const open = ctx.net.client
  let accept = () => {}
  const waiting = new Promise<void>((r) => {
    accept = r
  })
  // Conexão que só abre quando o teste mandar.
  const slow = () => {
    const real = open()
    return {
      ...real,
      get isOpen() {
        return real.isOpen
      },
      get isConnecting() {
        return true
      },
      open: (h: Parameters<typeof real.open>[0]) => {
        void waiting.then(() => real.open(h))
      },
    }
  }
  render(
    createElement(LiveComponentsProvider, {
      url: 'ws://app.test/api/live/ws',
      transport: slow,
      reconnectInterval: 20,
      children: createElement(NoteView),
    }),
  )
  fireEvent.change(input(), { target: { value: 'cedo' } })
  await sleep(wait)
  act(() => {
    note.$updateLocal({ owner: 'x' })
  }) // força um render
  expect(input().value).toBe('cedo')

  accept()
  await mounted()
  await until(() => note.$state.text === 'cedo', 'chegar ao servidor')
  await note.shout()
  await until(() => note.$state.text === 'CEDO', 'action depois do campo')
  expect(input().value).toBe('CEDO')
})
