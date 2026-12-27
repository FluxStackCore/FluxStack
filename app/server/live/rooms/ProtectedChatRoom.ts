// ProtectedChatRoom - sala do LiveProtectedChat, só para usuários autenticados
//
// É uma LiveRoom (e não uma sala por string) para que o navegador não consiga
// entrar por conta própria: numa sala sem classe, qualquer componente da página,
// mesmo anônimo, poderia dar join e ler ou forjar mensagens.

import { LiveRoom } from '@fluxstack/live'
import type { RoomJoinContext, RoomLeaveContext } from '@fluxstack/live'

export interface ProtectedChatMessage {
  id: number
  userId: string
  text: string
  timestamp: number
  isAdmin: boolean
}

interface ProtectedChatRoomState {
  messages: ProtectedChatMessage[]
  userCount: number
}

interface ProtectedChatEvents {
  'messages:changed': { messages: ProtectedChatMessage[] }
  'presence:changed': { userCount: number }
}

export class ProtectedChatRoom extends LiveRoom<ProtectedChatRoomState, { lastId: number }, ProtectedChatEvents> {
  static roomName = 'protected-chat'
  // Só o servidor emite: sem isto, um membro da sala pode forjar estes eventos pelo navegador.
  static $options = { clientEvents: [] }
  static defaultState: ProtectedChatRoomState = { messages: [], userCount: 0 }
  static defaultMeta = { lastId: 0 }

  onJoin(ctx: RoomJoinContext) {
    if (!ctx.session) return false
    this.setUserCount(this.state.userCount + 1)
  }

  onLeave(_ctx: RoomLeaveContext) {
    this.setUserCount(Math.max(0, this.state.userCount - 1))
  }

  addMessage(message: Omit<ProtectedChatMessage, 'id' | 'timestamp'>): ProtectedChatMessage {
    // Contador, não Date.now(): duas mensagens no mesmo milissegundo seriam apagadas juntas.
    const added = { ...message, id: ++this.meta.lastId, timestamp: Date.now() }
    this.setMessages([...this.state.messages, added].slice(-50))
    return added
  }

  deleteMessage(id: number) {
    this.setMessages(this.state.messages.filter((m) => m.id !== id))
  }

  clearMessages() {
    this.setMessages([])
  }

  private setMessages(messages: ProtectedChatMessage[]) {
    this.setState({ messages })
    this.emit('messages:changed', { messages })
  }

  private setUserCount(userCount: number) {
    this.setState({ userCount })
    this.emit('presence:changed', { userCount })
  }
}
