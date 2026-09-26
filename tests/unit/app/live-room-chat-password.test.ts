/**
 * LiveRoomChat — senha de sala.
 *
 * Regressão: `room.join()` é assíncrono e o componente testava
 * `'rejected' in result` sem `await` — sempre falso, então senha errada seguia
 * o fluxo de sucesso. Estes testes usam o LiveRoomManager real + RoomRegistry.
 */
import { beforeAll, describe, expect, it } from 'vitest'
import { LiveRoomChat } from '@server/live/LiveRoomChat'
import { ChatRoom } from '@server/live/rooms/ChatRoom'
import { DirectoryRoom } from '@server/live/rooms/DirectoryRoom'
import { createMockLiveWs, setupLiveRoomContext } from '../../utils/live-room-context'

beforeAll(() => {
  setupLiveRoomContext([ChatRoom, DirectoryRoom])
})

function newChat(username: string): LiveRoomChat {
  return new LiveRoomChat({ username }, createMockLiveWs())
}

describe('LiveRoomChat — salas com senha', () => {
  it('rejeita senha errada e aceita a correta', async () => {
    const owner = newChat('owner')
    const created = await owner.createRoom({ roomId: 'secreta', roomName: 'Secreta', password: 'pw-certa' })
    expect(created).toEqual({ success: true, roomId: 'secreta' })

    const intruder = newChat('intruder')
    const denied = await intruder.joinRoom({ roomId: 'secreta', password: 'errada' })
    expect(denied).toEqual({ success: false, error: 'Senha incorreta' })
    expect(intruder.state.activeRoom).toBeNull()
    expect(intruder.state.rooms).toEqual([])

    const noPassword = await intruder.joinRoom({ roomId: 'secreta' })
    expect(noPassword.success).toBe(false)

    const guest = newChat('guest')
    const accepted = await guest.joinRoom({ roomId: 'secreta', password: 'pw-certa' })
    expect(accepted).toEqual({ success: true, roomId: 'secreta' })
    expect(guest.state.activeRoom).toBe('secreta')
  })

  it('createRoom sobre sala protegida existente sem senha é recusado', async () => {
    const owner = newChat('owner2')
    await owner.createRoom({ roomId: 'vip', roomName: 'VIP', password: 'segredo' })

    const other = newChat('other')
    const result = await other.createRoom({ roomId: 'vip', roomName: 'Tomada' })
    expect(result.success).toBe(false)
  })

  it('sala sem senha continua aberta', async () => {
    const owner = newChat('owner3')
    await owner.createRoom({ roomId: 'aberta', roomName: 'Aberta' })

    const guest = newChat('guest3')
    expect(await guest.joinRoom({ roomId: 'aberta' })).toEqual({ success: true, roomId: 'aberta' })
  })
})
