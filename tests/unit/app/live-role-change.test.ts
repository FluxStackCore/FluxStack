// @vitest-environment jsdom
// Papel tirado e devolvido com a tela aberta: o painel some e volta sozinho, e quem decide é sempre o servidor.
import { createElement } from 'react'
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { AuthenticatedContext, LiveComponent } from '@fluxstack/live'
import type { LiveAuthContext } from '@fluxstack/live'
import { LiveComponentsProvider } from '@fluxstack/live/react'
import { Live } from '@/core/client'
import { sleep, startLiveServer, until } from '../../utils/live-server'

class OrdersPanel extends LiveComponent<{ orders: string[] }> {
  static componentName = 'OrdersPanel'
  static auth = { required: true, roles: ['admin'] }
  static publicActions = [] as const
  static updatableFields = [] as const
  static defaultState = { orders: [] as string[] }
  protected onMount() {
    this.state.orders = ['pedido 1']
  }
}

function Panel() {
  const panel = Live.use(OrdersPanel)
  return createElement('p', { 'data-testid': 'panel' }, `${panel.$errorCode ?? 'ok'}: ${panel.$state.orders.join()}`)
}

let ctx: Awaited<ReturnType<typeof startLiveServer>>
let roles: string[]
beforeEach(async () => {
  localStorage.clear()
  roles = ['admin']
  ctx = await startLiveServer([OrdersPanel], [])
  const login = async (): Promise<LiveAuthContext> => new AuthenticatedContext({ id: 'ana', roles: [...roles] })
  ctx.server.useAuth({ name: 'contas', authenticate: login, refresh: login })
})
afterEach(async () => {
  cleanup()
  await sleep(80)
  await ctx.server.shutdown()
})

const shown = () => screen.getByTestId('panel').textContent
const changeRoles = async (next: string[]) => {
  roles = next
  await ctx.server.refreshAuth()
}

it('o painel volta quando o papel é devolvido, sem recarregar', async () => {
  render(
    createElement(LiveComponentsProvider, {
      transport: ctx.net.client,
      auth: { token: 'ana' },
      children: createElement(Panel),
    }),
  )
  await until(() => shown() === 'ok: pedido 1', 'montar')

  await changeRoles(['user'])
  await until(() => shown() === 'AUTH_DENIED: ', 'sumir com os dados')

  // Sem o papel: nem outra mudança, nem uma queda, nem o estado guardado no navegador trazem o painel.
  const mounts = vi.spyOn(ctx.server.registry, 'mountComponent')
  await changeRoles(['user', 'editor'])
  await sleep(300)
  expect(shown()).toBe('AUTH_DENIED: ')
  ctx.net.drop()
  await sleep(100)
  await until(() => shown() === 'AUTH_DENIED: ', 'recusar de novo depois da queda')
  expect(ctx.server.registry.getStats().components).toBe(0)
  // E não fica insistindo.
  const tries = mounts.mock.calls.length
  await sleep(300)
  expect(mounts.mock.calls.length).toBe(tries)

  await changeRoles(['admin'])
  await until(() => shown() === 'ok: pedido 1', 'voltar')
})

it('volta também sem nenhuma queda de conexão no meio', async () => {
  render(
    createElement(LiveComponentsProvider, {
      transport: ctx.net.client,
      auth: { token: 'ana' },
      children: createElement(Panel),
    }),
  )
  await until(() => shown() === 'ok: pedido 1', 'montar')
  await changeRoles(['user'])
  await until(() => shown() === 'AUTH_DENIED: ', 'sumir com os dados')
  await sleep(300)
  expect(shown()).toBe('AUTH_DENIED: ')
  await changeRoles(['admin'])
  await until(() => shown() === 'ok: pedido 1', 'voltar')
})
