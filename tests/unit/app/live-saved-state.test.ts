// @vitest-environment jsdom
// Estado salvo no navegador: cada componente retoma o SEU, não o de outro item.
import { createElement } from 'react'
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, it } from 'vitest'
import { LiveComponent } from '@fluxstack/live'
import { LiveComponentsProvider, useLiveComponent } from '@fluxstack/live/react'
import { sleep, startLiveServer, until } from '../../utils/live-server'

class Item extends LiveComponent<{ id: number; note: string }> {
  static componentName = 'Item'
  static defaultState = { id: 0, note: '' }
  static publicActions = [] as const
  static updatableFields = [] as const
  static mountFields = ['id'] as const
  protected onMount() {
    this.state.note = `nota do ${this.state.id}`
  }
}

let ctx: Awaited<ReturnType<typeof startLiveServer>>
beforeEach(async () => {
  localStorage.clear()
  ctx = await startLiveServer([Item], [])
})
// A conexão fica 50 ms no pool depois do unmount: sem a espera, o próximo teste a herdaria.
afterEach(async () => {
  cleanup()
  await sleep(80)
  await ctx.server.shutdown()
})

function ItemView({ id }: { id: number }) {
  const item = useLiveComponent('Item', { id, note: '' })
  return createElement('p', null, `item ${id}: ${item.$state.note}`)
}
const open = (...ids: number[]) =>
  render(
    createElement(LiveComponentsProvider, {
      url: 'ws://app.test/api/live/ws',
      transport: ctx.net.client,
      reconnectInterval: 20,
      children: ids.map((id) => createElement(ItemView, { key: id, id })),
    }),
  )
const shows = (id: number) => until(() => screen.queryByText(`item ${id}: nota do ${id}`), `item ${id}`)

it('abrir outro item não retoma o anterior', async () => {
  const first = open(1)
  await shows(1)
  await sleep(80)
  first.unmount()
  open(2)
  await shows(2)
  await sleep(80)
  await shows(2)
})

it('dois itens na mesma página voltam certos depois de uma queda', async () => {
  open(1, 2)
  await shows(1)
  await shows(2)
  await sleep(80)
  ctx.net.drop()
  await until(() => ctx.server.registry.getStats().components === 0, 'cair')
  await until(() => ctx.server.registry.getStats().components === 2, 'voltar')
  await sleep(80)
  await shows(1)
  await shows(2)
})
