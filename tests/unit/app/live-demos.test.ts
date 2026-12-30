// @vitest-environment jsdom
// Demos do modelo contra um LiveServer real em memória: vão para os projetos criados.
import { createElement, type ComponentType } from 'react'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, it } from 'vitest'
import type { LiveServer } from '@fluxstack/live'
import { LiveComponentsProvider, useLiveComponents } from '@fluxstack/live-react'
import { AuthDemo } from '@client/src/live/AuthDemo'
import { FormDemo } from '@client/src/live/FormDemo'
import { DevAuthProvider } from '@server/auth/DevAuthProvider'
import { LiveAdminPanel } from '@server/live/LiveAdminPanel'
import { LiveCounter } from '@server/live/LiveCounter'
import { LiveForm } from '@server/live/LiveForm'
import { CounterRoom } from '@server/live/rooms/CounterRoom'
import { sleep, startLiveServer, until } from '../../utils/live-server'

let ctx: Awaited<ReturnType<typeof startLiveServer>>
let connection: ReturnType<typeof useLiveComponents>
function Spy() {
  connection = useLiveComponents()
  return null
}
const show = (demo: ComponentType) =>
  render(
    createElement(LiveComponentsProvider, {
      transport: ctx.net.client,
      reconnectInterval: 20,
      children: [createElement(Spy, { key: 'spy' }), createElement(demo, { key: 'demo' })],
    }),
  )
const button = (text: string) => screen.getByText<HTMLButtonElement>(text, { selector: 'button' })
const enabled = (text: string) => until(() => !button(text).disabled, `liberar "${text}"`)

beforeEach(async () => {
  localStorage.clear()
  ctx = await startLiveServer([LiveForm, LiveCounter, LiveAdminPanel], [CounterRoom])
  const server: LiveServer = ctx.server
  server.useAuth(new DevAuthProvider())
})
afterEach(async () => {
  cleanup()
  await sleep(80)
  await ctx.server.shutdown()
})

const typeMessage = async (value: string) => {
  show(FormDemo)
  await enabled('Clear')
  const field = screen.getByPlaceholderText<HTMLTextAreaElement>('Tell us what you want to build...')
  field.focus()
  fireEvent.change(field, { target: { value } })
  field.blur()
  return field
}

it('formulário: "Clear" esvazia também o campo que acabou de ser editado', async () => {
  const field = await typeMessage('rascunho')
  fireEvent.click(button('Clear'))
  await sleep(400)
  expect(field.value).toBe('')
})

it('autenticação: Logout desloga, também depois de uma reconexão', async () => {
  show(AuthDemo)
  await until(() => connection?.connected, 'conectar')
  fireEvent.click(button('admin-token'))
  fireEvent.click(button('Login'))
  await until(() => connection.authenticated, 'login')
  fireEvent.click(button('Logout'))
  await until(() => !connection.authenticated, 'logout')
  ctx.net.drop()
  await until(() => !connection.connected, 'cair')
  await until(() => connection.connected, 'voltar')
  await sleep(200)
  expect(connection.authenticated).toBe(false)
})
