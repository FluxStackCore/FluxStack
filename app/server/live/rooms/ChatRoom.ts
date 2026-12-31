// ChatRoom - Typed room with lifecycle hooks using @fluxstack/live LiveRoom

import { LiveRoom } from '@fluxstack/live'
import type { RoomJoinContext } from '@fluxstack/live'
import { DirectoryRoom } from './DirectoryRoom'
import { createHash, randomBytes, timingSafeEqual } from 'crypto'

export interface ChatMessage {
  id: string
  user: string
  text: string
  timestamp: number
}

interface ChatState {
  messages: ChatMessage[]
  isPrivate: boolean
}

interface ChatMeta {
  /** Server-only: password hash. Never sent to clients. */
  password: string | null
  createdBy: string | null
}

interface ChatEvents {
  'chat:message': ChatMessage
}

/** O que cada pessoa mostra às outras da sala. */
interface ChatPerson {
  name: string
  typing: boolean
}

/** Payload de join vem do cliente (unknown): extrai `password` só se for string. */
function readPassword(payload: unknown): string | undefined {
  if (typeof payload !== 'object' || payload === null || !('password' in payload)) return undefined
  const { password } = payload
  return typeof password === 'string' ? password : undefined
}

export class ChatRoom extends LiveRoom<ChatState, ChatMeta, ChatEvents, ChatPerson> {
  static roomName = 'chat'
  // Quem está na sala: uma entrada por pessoa, com quantas abas for, e sem piscar numa queda curta.
  static presence = true
  static defaultState: ChatState = { messages: [], isPrivate: false }
  static defaultMeta: ChatMeta = { password: null, createdBy: null }
  // Só o servidor emite: sem isto, um membro da sala pode forjar estes eventos pelo navegador.
  static $options = { maxMembers: 100, clientEvents: [] }

  /** Hash a password using SHA-256 with a random salt. Returns "salt:hash". */
  private static hashPassword(password: string): string {
    const salt = randomBytes(16).toString('hex')
    const hash = createHash('sha256')
      .update(salt + password)
      .digest('hex')
    return salt + ':' + hash
  }

  /** Verify a password against a stored "salt:hash" string using constant-time comparison. */
  private static verifyPassword(password: string, stored: string): boolean {
    const [salt, hash] = stored.split(':')
    if (!salt || !hash) return false
    const computed = createHash('sha256')
      .update(salt + password)
      .digest('hex')
    const bufA = Buffer.from(computed, 'hex')
    const bufB = Buffer.from(hash, 'hex')
    if (bufA.length !== bufB.length) return false
    return timingSafeEqual(bufA, bufB)
  }

  /** Set a password for this room. Pass null to remove. */
  setPassword(password: string | null) {
    this.meta.password = password ? ChatRoom.hashPassword(password) : null
    this.setState({ isPrivate: password !== null })
  }

  onJoin(ctx: RoomJoinContext) {
    // Validate password if room is protected
    if (this.meta.password) {
      const provided = readPassword(ctx.payload)
      if (!provided || !ChatRoom.verifyPassword(provided, this.meta.password)) {
        return false // Rejected — wrong or missing password
      }
    }
  }

  /**
   * A senha vive em `meta` e some junto com a sala: tira a sala da lista, senão
   * ela seguiria anunciada como privada e reabriria aceitando qualquer senha.
   */
  onDestroy() {
    const directory = this._manager.getRoomInstance?.(`${DirectoryRoom.roomName}:main`)
    if (directory instanceof DirectoryRoom) directory.removeRoom(this.id.slice(`${ChatRoom.roomName}:`.length))
  }

  addMessage(user: string, text: string) {
    const msg: ChatMessage = {
      id: `msg-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      user,
      text,
      timestamp: Date.now(),
    }
    this.setState({
      messages: [...this.state.messages.slice(-99), msg],
    })
    this.emit('chat:message', msg)
    return msg
  }
}
