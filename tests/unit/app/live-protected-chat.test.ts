/** LiveProtectedChat com LiveRoomManager e sala reais. */
import { beforeEach, describe, expect, it } from 'vitest'
import { LiveProtectedChat } from '@server/live/LiveProtectedChat'
import { ProtectedChatRoom } from '@server/live/rooms/ProtectedChatRoom'
import { AuthenticatedContext } from '@fluxstack/live'
import { createMockLiveWs, setupLiveRoomContext } from '../../utils/live-room-context'

let rooms: ReturnType<typeof setupLiveRoomContext>['roomManager']
beforeEach(() => {
  rooms = setupLiveRoomContext([ProtectedChatRoom]).roomManager
})

function newChat(id: string, roles: string[] = []) {
  const ws = createMockLiveWs()
  const auth = new AuthenticatedContext({ id, roles })
  ws.data.authContext = auth
  const chat = new LiveProtectedChat({}, ws)
  chat.setAuthContext(auth)
  return chat
}
const texts = (chat: LiveProtectedChat) => chat.state.messages.map((m) => m.text)

describe('LiveProtectedChat', () => {
  it('quem entra na mesma sala troca mensagens, e quem chega depois vê o histórico', async () => {
    const [ana, bia, caio] = [newChat('ana'), newChat('bia'), newChat('caio')]
    await ana.join({ room: 'geral' })
    await bia.join({ room: 'geral' })
    await ana.sendMessage({ text: 'oi' })
    expect([texts(ana), texts(bia)]).toEqual([['oi'], ['oi']])
    await caio.join({ room: 'geral' })
    expect(texts(caio)).toEqual(['oi'])
    expect(ana.state.userCount).toBe(3)
  })

  it('apagar e limpar chegam a todos', async () => {
    const [ana, bia] = [newChat('ana'), newChat('bia')]
    await ana.join({ room: 'geral' })
    await bia.join({ room: 'geral' })
    const { messageId } = await ana.sendMessage({ text: 'um' })
    await ana.sendMessage({ text: 'dois' })
    await bia.deleteMessage({ messageId })
    expect(texts(ana)).toEqual(['dois'])
    await bia.clearMessages()
    expect(texts(ana)).toEqual([])
  })

  it('trocar de sala sai da anterior; entrar duas vezes não dobra a mensagem', async () => {
    const [ana, bia] = [newChat('ana'), newChat('bia')]
    await bia.join({ room: 'a' })
    await ana.join({ room: 'a' })
    await ana.join({ room: 'b' })
    await bia.sendMessage({ text: 'só em a' })
    expect(texts(ana)).toEqual([])
    await ana.join({ room: 'a' })
    await ana.join({ room: 'a' })
    await bia.sendMessage({ text: 'voltou' })
    expect(texts(ana)).toEqual(['só em a', 'voltou'])
  })

  it('sem sala, enviar é um erro em vez de uma mensagem que ninguém recebe', async () => {
    await expect(newChat('ana').sendMessage({ text: 'oi' })).rejects.toThrow(/sala/i)
  })

  it('a sala não aceita quem não está autenticado', async () => {
    const result = await rooms.joinRoom('x', 'protected-chat:geral', createMockLiveWs())
    expect(result.rejected).toBe(true)
  })
})
