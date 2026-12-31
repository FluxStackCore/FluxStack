/** Regras de sala do chat com LiveRoomManager e salas reais. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { LivePingPong } from '@server/live/LivePingPong'
import { LiveRoomChat } from '@server/live/LiveRoomChat'
import { ChatRoom } from '@server/live/rooms/ChatRoom'
import { DirectoryRoom } from '@server/live/rooms/DirectoryRoom'
import { PingRoom } from '@server/live/rooms/PingRoom'
import { createMockLiveWs, setupLiveRoomContext } from '../../utils/live-room-context'

let rooms: ReturnType<typeof setupLiveRoomContext>['roomManager']

beforeEach(() => {
  rooms = setupLiveRoomContext([ChatRoom, DirectoryRoom, PingRoom]).roomManager
})
afterEach(() => {
  vi.useRealTimers()
})

const newChat = (state: Partial<typeof LiveRoomChat.defaultState> = {}) =>
  new LiveRoomChat({ username: 'ana', ...state }, createMockLiveWs())
const texts = (chat: LiveRoomChat, room: string) => chat.state.messages[room]?.map((m) => m.text)

it('switchRoom vazio volta para a lista de salas', async () => {
  const chat = newChat()
  await chat.joinRoom({ roomId: 'time' })
  await chat.switchRoom({ roomId: '' })
  expect(chat.state.activeRoom).toBeNull()
  await expect(chat.switchRoom({ roomId: 'outra' })).rejects.toThrow('Você não está nesta sala')
})

describe('LiveRoomChat — criar sala', () => {
  it('recusa o nome de uma sala em que já estou, sem perder histórico nem duplicar mensagem', async () => {
    const chat = newChat()
    await chat.joinRoom({ roomId: 'time' })
    await chat.sendMessage({ text: 'velha' })
    expect((await chat.createRoom({ roomId: 'time', roomName: 'Time' })).success).toBe(false)
    await chat.sendMessage({ text: 'nova' })
    expect(texts(chat, 'time')).toEqual(['velha', 'nova'])
  })

  it('entrar e sair rápido, sem esperar: a sala não fica marcada como aberta, e dá para entrar de novo', async () => {
    const chat = newChat()
    const other = newChat()
    await other.joinRoom({ roomId: 'rapida' })
    const entering = chat.joinRoom({ roomId: 'rapida' })
    const leaving = chat.leaveRoom({ roomId: 'rapida' })
    await Promise.all([entering, leaving])
    expect(chat.state.rooms).toEqual([])

    await chat.joinRoom({ roomId: 'rapida' })
    await other.sendMessage({ text: 'chegou?' })
    expect(chat.state.rooms.map(({ id }) => id)).toEqual(['rapida'])
    expect(chat.state.messages['rapida']?.map(({ text }) => text)).toEqual(['chegou?'])
  })

  it('não toma uma sala pública de outra pessoa', async () => {
    const owner = newChat()
    await owner.createRoom({ roomId: 'aberta', roomName: 'Aberta' })
    expect((await newChat().createRoom({ roomId: 'aberta', roomName: 'x', password: 'minha' })).success).toBe(false)
    expect((await newChat().joinRoom({ roomId: 'aberta' })).success).toBe(true)
  })

  it('não toma uma sala padrão, mesmo vazia', async () => {
    expect((await newChat().createRoom({ roomId: 'general', roomName: 'Geral', password: 'x' })).success).toBe(false)
  })
})

describe('LiveRoomChat — sala com senha', () => {
  it('não envia mensagem para sala em que não entrou, mesmo com activeRoom forjado', async () => {
    const owner = newChat()
    await owner.createRoom({ roomId: 'vip', roomName: 'VIP', password: 'certa' })
    const intruder = newChat({ activeRoom: 'vip' })
    await expect(intruder.sendMessage({ text: 'invadi' })).rejects.toThrow()
    expect(texts(owner, 'vip')).toEqual([])
    expect(LiveRoomChat.updatableFields).toEqual([])
  })

  it('vazia por 5 minutos, sai da lista e não reabre com senha errada', async () => {
    vi.useFakeTimers()
    const owner = newChat()
    const other = newChat()
    await owner.createRoom({ roomId: 'priv', roomName: 'Priv', password: 'certa' })
    await vi.advanceTimersByTimeAsync(0)
    expect(other.state.customRooms.map((r) => r.id)).toEqual(['priv'])

    await owner.leaveRoom({ roomId: 'priv' })
    await vi.advanceTimersByTimeAsync(5 * 60_000 + 1)
    expect(other.state.customRooms).toEqual([])
    expect((await other.joinRoom({ roomId: 'priv', password: 'errada' })).success).toBe(false)
    expect(rooms.getRoomInstance('chat:priv')).toBeUndefined()
  })
})

it('quem para de teclar deixa de aparecer digitando depois de 4 segundos, e ao trocar de sala', async () => {
  vi.useFakeTimers()
  const chat = newChat()
  await chat.joinRoom({ roomId: 'a' })
  await chat.joinRoom({ roomId: 'b' })
  const typing = () => ['a', 'b'].map((room) => rooms.getPresence(`chat:${room}`)?.list()[0]?.typing ?? false)
  await chat.setTyping({ typing: true })
  await vi.advanceTimersByTimeAsync(3000)
  await chat.setTyping({ typing: true })
  await vi.advanceTimersByTimeAsync(3000)
  expect(typing()).toEqual([false, true])
  await chat.switchRoom({ roomId: 'a' })
  await chat.setTyping({ typing: true })
  expect(typing()).toEqual([true, false])
  await vi.advanceTimersByTimeAsync(4100)
  expect(typing()).toEqual([false, false])
})

describe('LivePingPong', () => {
  it('o primeiro a entrar vê quem chega e quem sai', async () => {
    const first = new LivePingPong({}, createMockLiveWs())
    const second = new LivePingPong({}, createMockLiveWs())
    await vi.waitFor(() => expect(first.state.onlineCount).toBe(2))
    expect(second.state.onlineCount).toBe(2)
    await rooms.leaveRoom(second.id, 'ping:global')
    expect(first.state.onlineCount).toBe(1)
  })
})
