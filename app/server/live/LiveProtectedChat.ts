// LiveProtectedChat - Exemplo de Live Component com autenticação
//
// Demonstra como usar o sistema de auth em Live Components:
// - static auth: define que o componente requer autenticação
// - static actionAuth: define permissões por action
// - this.$auth: acessa o contexto de auth dentro do componente
//
// Client usage:
//   import type { LiveProtectedChat as _Client } from '@client/src/live/ProtectedChat'

import { LiveComponent } from '@core/types/types'
import type { LiveComponentAuth, LiveActionAuthMap } from '@core/types/types'
import { ProtectedChatRoom, type ProtectedChatMessage } from './rooms/ProtectedChatRoom'

interface ProtectedChatState {
  messages: ProtectedChatMessage[]
  userCount: number
  currentUser: string | null
  isAdmin: boolean
}

export class LiveProtectedChat extends LiveComponent<ProtectedChatState> {
  static componentName = 'LiveProtectedChat'
  static publicActions = ['join', 'sendMessage', 'deleteMessage', 'clearMessages', 'getAuthInfo'] as const
  // O cliente só muda o estado pelas actions.
  static updatableFields = []

  static defaultState: ProtectedChatState = {
    messages: [],
    userCount: 0,
    currentUser: null,
    isAdmin: false,
  }

  // Auth: componente requer autenticação
  static auth: LiveComponentAuth = {
    required: true,
  }

  // Auth por action: deleteMessage requer permissão 'chat.admin'
  static actionAuth: LiveActionAuthMap = {
    deleteMessage: { permissions: ['chat.admin'] },
    clearMessages: { roles: ['admin'] },
  }

  private roomId: string | null = null

  /** Montado com `room`: entra direto. */
  protected override async onMount() {
    if (this.room) await this.join({ room: this.room })
  }

  /**
   * Entra na sala (saindo da anterior) e configura info do usuário autenticado
   */
  async join(payload: { room: string }) {
    const room = this.$room(ProtectedChatRoom, payload.room)
    const result = await room.join()
    if (result.rejected) throw new Error(`Não foi possível entrar na sala: ${result.reason}`)

    if (this.roomId !== payload.room) {
      const previous = this.roomId
      this.roomId = payload.room
      if (previous) await this.$room(ProtectedChatRoom, previous).leave()
      room.on('messages:changed', ({ messages }) => this.setState({ messages }))
      room.on('presence:changed', ({ userCount }) => this.setState({ userCount }))
    }

    // Usar $auth para identificar o usuário
    const userId = this.$auth.session?.id || this.userId || 'anonymous'
    const isAdmin = this.$auth.hasRole('admin')

    this.setState({
      currentUser: userId,
      isAdmin,
      messages: room.state.messages,
      userCount: room.state.userCount,
    })

    return { success: true, userId, isAdmin }
  }

  private currentRoom() {
    if (!this.roomId) throw new Error('Entre numa sala antes')
    return this.$room(ProtectedChatRoom, this.roomId)
  }

  /**
   * Envia mensagem - qualquer usuário autenticado pode enviar
   */
  async sendMessage(payload: { text: string }) {
    if (!payload.text?.trim()) {
      throw new Error('Escreva a mensagem')
    }

    // O evento da sala atualiza o estado de todos, inclusive o deste componente.
    const message = this.currentRoom().addMessage({
      userId: this.$auth.session?.id || this.userId || 'unknown',
      text: payload.text.trim(),
      isAdmin: this.$auth.hasRole('admin'),
    })

    return { success: true, messageId: message.id }
  }

  /**
   * Deleta uma mensagem - requer permissão 'chat.admin'
   * (protegido via static actionAuth)
   */
  async deleteMessage(payload: { messageId: number }) {
    this.currentRoom().deleteMessage(payload.messageId)
    return { success: true }
  }

  /**
   * Limpa todas as mensagens - requer role 'admin'
   * (protegido via static actionAuth)
   */
  async clearMessages() {
    this.currentRoom().clearMessages()
    return { success: true }
  }

  /**
   * Retorna info do usuário autenticado (sem restrição extra)
   */
  async getAuthInfo() {
    return {
      authenticated: this.$auth.authenticated,
      userId: this.$auth.session?.id,
      roles: this.$auth.session?.roles,
      permissions: this.$auth.session?.permissions,
      isAdmin: this.$auth.hasRole('admin'),
    }
  }
}
