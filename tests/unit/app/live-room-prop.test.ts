// @vitest-environment jsdom
// Trocar a prop `room` de um componente montado muda de sala no servidor.
import { createElement } from 'react'
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { LiveComponent } from '@fluxstack/live'
import { LiveComponentsProvider, useLiveComponent } from '@fluxstack/live-react'
import { sleep, startLiveServer, until } from '../../utils/live-server'

class Board extends LiveComponent<{ room: string; notes: string }> {
  static componentName = 'Board'
  static defaultState = { room: '', notes: '' }
  static publicActions = [] as const
  protected onMount() {
    this.state.room = this.room ?? 'nenhuma'
    this.state.notes = `${this.state.notes}[${this.room}]`
  }
}

let ctx: Awaited<ReturnType<typeof startLiveServer>>
beforeEach(async () => {
  localStorage.clear()
  ctx = await startLiveServer([Board], [])
})
afterEach(async () => {
  cleanup()
  await sleep(80)
  await ctx.server.shutdown()
})

function BoardView({ room }: { room: string }) {
  const board = useLiveComponent('Board', { room: '', notes: '' }, { room })
  return createElement('p', null, `${board.$state.room} ${board.$state.notes}`)
}
const tree = (room: string) =>
  createElement(LiveComponentsProvider, {
    url: 'ws://app.test/api/live/ws',
    transport: ctx.net.client,
    reconnectInterval: 20,
    children: createElement(BoardView, { room }),
  })
const shows = (room: string) => until(() => screen.queryByText(`${room} [${room}]`), room)
const members = (room: string) => ctx.server.roomManager.getMemberCount(room)

it('muda de sala, sem levar o estado da anterior', async () => {
  const view = render(tree('s1'))
  await shows('s1')
  await sleep(80)
  view.rerender(tree('s2'))
  await shows('s2')
  expect([members('s1'), members('s2')]).toEqual([0, 1])
  expect(ctx.server.registry.getStats().components).toBe(1)
})

it('trocas rápidas terminam só na última sala', async () => {
  const view = render(tree('s1'))
  await sleep(3)
  for (const room of ['s2', 's3', 's1', 's4']) {
    view.rerender(tree(room))
    await sleep(2)
  }
  await shows('s4')
  await sleep(100)
  await shows('s4')
  expect(['s1', 's2', 's3', 's4'].map(members)).toEqual([0, 0, 0, 1])
  expect(ctx.server.registry.getStats().components).toBe(1)
})
