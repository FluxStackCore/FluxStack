// @vitest-environment jsdom
// Live Component que ouve `revalidateTag`: quem está com a tela aberta recebe o dado novo.
import { createElement } from 'react'
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { LiveComponent } from '@fluxstack/live'
import { LiveComponentsProvider, useLiveComponent } from '@fluxstack/live-react'
import { cached, onRevalidate, revalidateTag } from '@server/cache'
import { pageCacheRegistry } from '@core/plugins/built-in/rsc/revalidate'
import { sleep, startLiveServer, until } from '../../utils/live-server'

let orders = 0
let queries = 0
let loads = 0
let loading = 0
let overlaps = 0
let mounts = 0
let destroys = 0

const getOrders = cached(
  async () => {
    queries++
    return orders
  },
  { key: 'teste:pedidos', tags: ['pedidos'] },
)

class LiveOrders extends LiveComponent<{ orders: number }> {
  static componentName = 'LiveOrders'
  static defaultState = { orders: -1 }
  static publicActions = [] as const
  static updatableFields = [] as const
  private stop = () => {}
  private busy = false

  protected onMount() {
    mounts++
    this.stop = onRevalidate(['pedidos'], () => this.heard())
    return this.load()
  }
  protected onDestroy() {
    destroys++
    this.stop()
  }
  /** Chamado pelo cache: nunca duas vezes ao mesmo tempo para o mesmo componente. */
  private async heard() {
    if (this.busy) overlaps++
    this.busy = true
    await this.load()
    this.busy = false
  }
  private async load() {
    loads++
    loading++
    await sleep(15) // uma busca que demora: sem a trava, duas rodariam juntas
    this.state.orders = await getOrders()
    loading--
  }
}

let ctx: Awaited<ReturnType<typeof startLiveServer>>
beforeEach(async () => {
  orders = 1
  queries = loads = loading = overlaps = mounts = destroys = 0
  await revalidateTag('pedidos')
  await pageCacheRegistry.idle()
  ctx = await startLiveServer([LiveOrders], [])
})
afterEach(async () => {
  cleanup()
  await sleep(80)
  await ctx.server.shutdown()
})

function Orders({ who }: { who: string }) {
  const live = useLiveComponent('LiveOrders', { orders: -1 })
  return createElement('p', null, `${who}: ${live.$state.orders}`)
}
/** Uma aba: conexão própria (o endereço diferente impede que as duas dividam uma). */
const open = (who: string) =>
  render(
    createElement(LiveComponentsProvider, {
      url: `ws://app.test/api/live/ws?aba=${who}`,
      transport: ctx.net.client,
      reconnectInterval: 20,
      children: createElement(Orders, { who }),
    }),
  )
const shows = (who: string, count: number) =>
  until(() => screen.queryByText(`${who}: ${count}`), `${who} com ${count} (tela: ${document.body.textContent})`)
const components = () => ctx.server.registry.getStats().components

it('duas conexões, 100 invalidações seguidas e uma queda no meio: as duas terminam com o dado novo', async () => {
  open('ana')
  await shows('ana', 1)
  open('bia')
  await shows('bia', 1)
  expect(queries).toBe(1) // o dado é de `cached()`: uma consulta para as duas

  for (let i = 0; i < 100; i++) {
    orders++
    await revalidateTag('pedidos')
    if (i === 50) {
      ctx.net.drop() // a conexão da bia cai
      await until(() => destroys === 1, 'cair')
    }
  }
  await shows('ana', 101)
  // A bia volta sozinha: o `onMount` roda de novo e busca o dado de agora. O que ela perdeu na queda não importa.
  await until(() => mounts === 3, 'voltar')
  await shows('bia', 101)

  await pageCacheRegistry.idle()
  await until(() => loading === 0, 'buscas terminarem')
  expect(overlaps).toBe(0)
  // 2 ao abrir, 1 na volta da bia, e poucas pelas 100 invalidações (juntas em janelas de 50 ms): nunca 200.
  expect(loads).toBeLessThan(20)
  expect(queries).toBeLessThan(20)
}, 30_000)

it('fechar a tela para de ouvir', async () => {
  const tab = open('ana')
  await shows('ana', 1)
  tab.unmount()
  await until(() => components() === 0, 'sair')
  const before = loads
  orders = 5
  await revalidateTag('pedidos')
  await pageCacheRegistry.idle()
  await sleep(80)
  expect(loads).toBe(before)
})
