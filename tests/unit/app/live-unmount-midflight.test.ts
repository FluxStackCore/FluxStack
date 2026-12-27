// @vitest-environment jsdom
// Fechar a tela antes de o servidor responder ao mount não deixa o componente
// (nem a presença dele na sala) órfão enquanto a conexão da página seguir viva.
import { createElement } from 'react'
import { cleanup, render } from '@testing-library/react'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { LiveComponent } from '@fluxstack/live'
import { LiveComponentsProvider, useLiveComponent } from '@fluxstack/live-react'
import { sleep, startLiveServer, until } from '../../utils/live-server'

class Card extends LiveComponent<{ n: number }> {
  static componentName = 'Card'
  static defaultState = { n: 0 }
  static publicActions = [] as const
  protected async onMount() {
    await sleep(20)
  }
}

let ctx: Awaited<ReturnType<typeof startLiveServer>>
beforeEach(async () => {
  localStorage.clear()
  ctx = await startLiveServer([Card], [])
})
afterEach(async () => {
  cleanup()
  await sleep(80)
  await ctx.server.shutdown()
})

function CardView() {
  useLiveComponent('Card', { n: 0 }, { room: 'sala' })
  return null
}
let onServerMessage: (data: unknown) => void = () => {}
const client = () => {
  const transport = ctx.net.client()
  const { open } = transport
  transport.open = (h) =>
    open.call(transport, {
      ...h,
      onMessage(data) {
        h.onMessage(data)
        onServerMessage(data)
      },
    })
  return transport
}
const tree = (open: boolean) =>
  createElement(LiveComponentsProvider, {
    url: 'ws://app.test/api/live/ws',
    transport: client,
    reconnectInterval: 20,
    children: open ? createElement(CardView) : null,
  })
const mounted = () => ctx.server.registry.getStats().components
const members = () => ctx.server.roomManager.getMemberCount('sala')

it('no primeiro mount', async () => {
  const view = render(tree(true))
  await until(() => members() === 1, 'entrar')
  view.rerender(tree(false))
  await sleep(80)
  expect([mounted(), members()]).toEqual([0, 0])
})

// A janela é de um microtask entre a resposta do mount e o render: varre em volta dela.
it.each([0, 1, 2, 3, 4, 5, 6])('%i microtasks depois da resposta do mount', async (wait) => {
  const view = render(tree(true))
  let closed = false
  onServerMessage = async (data) => {
    if (closed || !/requestId.*initialState|initialState.*requestId/.test(String(data))) return
    closed = true
    for (let i = 0; i < wait; i++) await Promise.resolve()
    view.rerender(tree(false))
  }
  await until(() => closed, 'fechar')
  onServerMessage = () => {}
  await sleep(80)
  expect([mounted(), members()]).toEqual([0, 0])
})

it('na re-hidratação (F5 ou volta da conexão)', async () => {
  const view = render(tree(true))
  await sleep(100)
  view.rerender(tree(false))
  await until(() => mounted() === 0, 'sair')
  view.rerender(tree(true))
  await until(() => members() === 1, 'voltar')
  view.rerender(tree(false))
  await until(() => mounted() === 0 && members() === 0, 'sair de novo')
})

// Navegar com um provider por página, ou o Fast Refresh remontar o App: a conexão
// volta do pool antes dos 50 ms e o servidor não percebe a saída sozinho.
it('quando o provider inteiro remonta com a mesma conexão', async () => {
  for (let i = 0; i < 4; i++) {
    const page = render(tree(true))
    await sleep(i * 15)
    page.unmount()
  }
  render(tree(true))
  await sleep(150)
  expect([mounted(), members()]).toEqual([1, 1])
})
