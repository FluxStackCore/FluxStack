// Quem está na sala do chat e quem está digitando, com um LiveServer real em memória.
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { LiveRoomChat } from '@server/live/LiveRoomChat'
import { ChatRoom } from '@server/live/rooms/ChatRoom'
import { DirectoryRoom } from '@server/live/rooms/DirectoryRoom'
import { startLiveServer, until } from '../../utils/live-server'

let live: Awaited<ReturnType<typeof startLiveServer>>['live']
beforeEach(async () => {
  live = (await startLiveServer([LiveRoomChat], [ChatRoom, DirectoryRoom])).live
})
afterEach(() => live.close())

async function person(username: string, user?: { id: string; name: string }) {
  const client = await live.connect(user ? { user } : {})
  const chat = await client.mount(LiveRoomChat, { initialState: { username } })
  const room = chat.room<ChatRoom>('chat:general')
  const people = () => room.presence.map((p) => `${p.name} ${p.tabs}${p.typing ? ' digitando' : ''}`).sort()
  return { client, chat, people }
}
const ACCOUNT = { id: 'u1', name: 'Ana Souza' }
const see = (who: { people: () => string[] }, expected: string[]) =>
  until(() => JSON.stringify(who.people()) === JSON.stringify(expected), JSON.stringify(expected))

describe('chat: quem está na sala', () => {
  it('a mesma conta em duas abas é uma pessoa; o estado da sala não tem mais contagem', async () => {
    const [ana, ana2, bia] = [await person('Edge-1', ACCOUNT), await person('Core-2', ACCOUNT), await person('bia')]
    for (const { chat } of [ana, ana2, bia]) await chat.call('joinRoom', { roomId: 'general' })
    await see(bia, ['Ana Souza 2', 'bia 1'])
    expect(live.server.roomManager.getRoomState('chat:general')).toEqual({ messages: [], isPrivate: false })
    await ana2.chat.call('leaveRoom', { roomId: 'general' })
    await see(bia, ['Ana Souza 1', 'bia 1'])
  })

  it('digitando aparece para os outros e some ao enviar e ao sair da sala', async () => {
    const [ana, bia] = [await person('ana'), await person('bia')]
    for (const { chat } of [ana, bia]) await chat.call('joinRoom', { roomId: 'general' })
    const typing = () => ana.chat.call('setTyping', { typing: true })

    await typing()
    await see(bia, ['ana 1 digitando', 'bia 1'])
    await ana.chat.call('sendMessage', { text: 'oi' })
    await see(bia, ['ana 1', 'bia 1'])

    await typing()
    await see(bia, ['ana 1 digitando', 'bia 1'])
    await ana.chat.call('leaveRoom', { roomId: 'general' })
    await see(bia, ['bia 1'])
    await ana.chat.call('joinRoom', { roomId: 'general' })
    await see(bia, ['ana 1', 'bia 1'])
  })

  it('login com a sala aberta mostra o nome da conta; logout volta ao da página', async () => {
    const [ana, bia] = [await person('ana'), await person('bia')]
    for (const { chat } of [ana, bia]) await chat.call('joinRoom', { roomId: 'general' })
    await see(bia, ['ana 1', 'bia 1'])
    await ana.client.login(ACCOUNT)
    await see(bia, ['Ana Souza 1', 'bia 1'])
    expect(bia.chat.room('chat:general').presence.map((p) => p.id)).toContain('u1')
    await ana.client.login()
    await see(bia, ['ana 1', 'bia 1'])
  })

  it('sala com senha: quem errou a senha não fica sabendo quem está nela', async () => {
    const [ana, eve] = [await person('ana'), await person('eve')]
    await ana.chat.call('createRoom', { roomId: 'vip', roomName: 'VIP', password: 'certa' })
    expect(await eve.chat.call('joinRoom', { roomId: 'vip', password: 'errada' })).toMatchObject({ success: false })
    await until(() => ana.chat.room('chat:vip').presence.length === 1, 'ana na sala')
    await live.settle()
    expect(eve.chat.room('chat:vip').presence).toEqual([])
  })
})
