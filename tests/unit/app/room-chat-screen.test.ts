// @vitest-environment jsdom
// Tela REAL do chat (RoomChatDemo) contra um LiveServer real em memória.
import { StrictMode, createElement } from 'react'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { ChatApp, startChatServer } from '../../utils/room-chat-app'
import { sleep, until } from '../../utils/live-server'

let ctx: Awaited<ReturnType<typeof startChatServer>>

beforeEach(async () => {
  // O jsdom não tem as janelas do <dialog>.
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true
  }
  HTMLDialogElement.prototype.close = function () {
    this.open = false
  }
  localStorage.clear()
  ctx = await startChatServer()
})
afterEach(async () => {
  cleanup()
  await sleep(50)
  await ctx.server.shutdown()
})

/** As salas só aceitam clique com o componente montado na tela (o servidor monta antes). */
const roomsEnabled = () =>
  until(() => {
    const room = screen.queryAllByText('Engineering')[0]?.closest('button')
    return room && !room.disabled
  }, 'liberar as salas')
const open = async () => {
  const view = render(createElement(StrictMode, null, createElement(ChatApp, { net: ctx.net })))
  await until(() => ctx.mounted() === 1, 'montar')
  await roomsEnabled()
  await sleep(150)
  return view
}
const click = async (text: string) => {
  fireEvent.click(screen.getAllByText(text)[0])
  await sleep(80)
}
const inRoom = () => screen.queryByPlaceholderText('Write a message...') !== null
/** Espera o texto aparecer: com a máquina ocupada, um tempo fixo não basta. */
const shown = (text: string) => until(() => screen.queryByText(text), `mostrar "${text}"`)
const say = async (text: string) => {
  await until(inRoom, 'abrir a sala')
  fireEvent.change(screen.getByPlaceholderText('Write a message...'), { target: { value: text } })
  await sleep(20)
  fireEvent.click(screen.getByText('Send'))
  await sleep(80)
}
const dropAndReturn = async () => {
  ctx.net.drop()
  await until(() => ctx.mounted() === 0, 'cair')
  await until(() => ctx.mounted() === 1, 'voltar')
  await roomsEnabled()
  await sleep(150)
}

describe('chat: entrar em sala', () => {
  it('depois de recarregar a página, a sala abre', async () => {
    const view = await open()
    await click('General')
    await until(inRoom, 'abrir a sala')
    await sleep(80)
    view.unmount()
    await until(() => ctx.mounted() === 0, 'desmontar')

    await open()
    await click('General')
    await until(inRoom, 'abrir a sala')
    await say('voltei')
    await shown('voltei')
  })

  it('depois de uma queda, a mensagem enviada aparece', async () => {
    await open()
    await click('General')
    await say('antes')
    await dropAndReturn()
    await say('depois')
    await shown('antes')
    await shown('depois')
  })

  it('depois de uma queda, dá para trocar para outra sala aberta', async () => {
    await open()
    await click('General')
    await say('na general')
    await click('Engineering')
    await sleep(60)
    await dropAndReturn()
    await click('General')
    await shown('na general')
  })
})

describe('chat: envio e erros', () => {
  it('o que se digita durante o envio da mensagem continua no campo', async () => {
    await open()
    await click('General')
    await until(inRoom, 'abrir a sala')
    const field = screen.getByPlaceholderText<HTMLInputElement>('Write a message...')
    fireEvent.change(field, { target: { value: 'primeira' } })
    fireEvent.keyDown(field, { key: 'Enter' })
    fireEvent.change(field, { target: { value: 'segunda' } })
    await shown('primeira')
    await sleep(100)
    expect(field.value).toBe('segunda')
  })

  it('mensagem que não foi enviada volta ao campo, com o motivo na tela', async () => {
    await open()
    await click('General')
    await until(inRoom, 'abrir a sala')
    const field = screen.getByPlaceholderText<HTMLInputElement>('Write a message...')
    fireEvent.change(field, { target: { value: 'sem rede' } })
    fireEvent.keyDown(field, { key: 'Enter' })
    ctx.net.drop()
    await until(() => field.value === 'sem rede', 'devolver o texto')
    await until(() => /connection lost/i.test(document.body.textContent ?? ''), 'mostrar o motivo')
  })

  it('nome de sala longo demais mostra o erro do servidor', async () => {
    await open()
    await click('Create room')
    fireEvent.change(screen.getByPlaceholderText('Product team'), { target: { value: 'a'.repeat(40) } })
    fireEvent.keyDown(screen.getByPlaceholderText('Product team'), { key: 'Enter' })
    await shown('Room ID/name too long')
  })
})
