// LiveRoomChat - Chat multi-salas using typed LiveRoom system

import { LiveComponent, type FluxStackWebSocket } from '@core/types/types'
import { ChatRoom } from './rooms/ChatRoom'
import { DirectoryRoom } from './rooms/DirectoryRoom'
import type { ChatMessage } from './rooms/ChatRoom'
import type { DirectoryEntry } from './rooms/DirectoryRoom'
import { DEFAULT_CHAT_ROOMS } from '@app/shared/chat-rooms'
import { logger } from '@core/utils/logger'

// Componente Cliente (Ctrl+Click para navegar)
import type { RoomChatDemo as _Client } from '@client/src/live/RoomChatDemo'

/** Sem tecla nova por este tempo, a pessoa parou de digitar. */
const TYPING_MS = 4000

export class LiveRoomChat extends LiveComponent<typeof LiveRoomChat.defaultState> {
  static componentName = 'LiveRoomChat'
  static publicActions = [
    'createRoom',
    'joinRoom',
    'leaveRoom',
    'switchRoom',
    'sendMessage',
    'setTyping',
    'setUsername',
  ] as const
  // O cliente só muda o estado pelas actions: activeRoom e username não são graváveis direto.
  static updatableFields = []
  // O nome é escolhido na página, ao montar
  static mountFields = ['username']
  static defaultState = {
    username: '',
    activeRoom: null as string | null,
    rooms: [] as { id: string; name: string; isPrivate: boolean }[],
    messages: {} as Record<string, ChatMessage[]>,
    customRooms: [] as DirectoryEntry[],
  }

  // Track event unsubscribers per room
  private roomListeners = new Map<string, (() => void)[]>()
  private directoryUnsubs: (() => void)[] = []
  /** O nome sorteado na página, para quem não tem conta. */
  private guestName = ''
  private typing: { roomId: string; timer: ReturnType<typeof setTimeout> } | null = null

  constructor(
    initialState: Partial<typeof LiveRoomChat.defaultState> = {},
    ws: FluxStackWebSocket,
    options?: { room?: string; userId?: string },
  ) {
    super(initialState, ws, options)

    // Auto-join the directory room so we can see rooms created by others
    const dir = this.$room(DirectoryRoom, 'main')
    // join() é assíncrono: a instância da sala só existe depois que ele resolve.
    dir
      .join()
      .then(() => {
        // Load existing custom rooms from directory state
        this.setState({ customRooms: dir.state.rooms || [] })
      })
      .catch((error: unknown) => {
        logger.error('[LiveRoomChat] não foi possível entrar na sala da lista:', error)
      })

    // Listen for directory events with safe cleanup on error
    const unsubs: (() => void)[] = []
    try {
      // Listen for new rooms being added
      unsubs.push(
        dir.on('room:added', (entry: DirectoryEntry) => {
          const current = this.state.customRooms.filter((r) => r.id !== entry.id)
          this.setState({ customRooms: [...current, entry] })
        }),
      )

      // Listen for rooms being removed
      unsubs.push(
        dir.on('room:removed', (data: { id: string }) => {
          this.setState({
            customRooms: this.state.customRooms.filter((r) => r.id !== data.id),
          })
        }),
      )

      this.directoryUnsubs = unsubs
    } catch (error) {
      // Cleanup any listeners that were successfully registered
      unsubs.forEach((fn) => fn())
      throw error
    }
  }

  /**
   * O estado re-hidratado (F5, queda de conexão) diz em que salas eu estava, mas
   * esta instância é nova e ainda não é membro de nenhuma: entra de novo.
   * Salas com senha saem da lista; a senha não fica no estado e é pedida de novo.
   */
  protected override onRehydrate(): void {
    const { rooms, activeRoom } = this.state
    this.setState({ rooms: [], messages: {}, activeRoom: null })
    void this.rejoinRooms(
      rooms.filter((r) => !r.isPrivate),
      activeRoom,
    )
  }

  private async rejoinRooms(rooms: { id: string; name: string }[], activeRoom: string | null) {
    for (const { id, name } of rooms) {
      try {
        await this.enterRoom(id, name)
      } catch (error) {
        logger.error(`[LiveRoomChat] não foi possível voltar para a sala '${id}':`, error)
      }
    }
    // Só se o usuário não abriu outra sala enquanto isso.
    if (activeRoom && !this.state.activeRoom && this.roomListeners.has(activeRoom)) {
      this.state.activeRoom = activeRoom
    }
  }

  /** Entra na sala, escuta as mensagens e carrega o histórico. `false` se a sala recusar. */
  private async enterRoom(roomId: string, roomName: string, password?: string): Promise<boolean> {
    const room = this.$room(ChatRoom, roomId)
    // await obrigatório: ChatRoom.onJoin recusa senha errada e o resultado só
    // existe quando a Promise resolve.
    const result = await room.join({ password })
    if (result.rejected) return false
    room.presence.set({ name: this.displayName })

    // Duas entradas ao mesmo tempo (duplo clique): um ouvinte só, senão a mensagem dobra.
    if (!this.roomListeners.has(roomId)) {
      this.roomListeners.set(roomId, [
        room.on('chat:message', (msg: ChatMessage) => {
          const msgs = this.state.messages[roomId] || []
          this.setState({
            messages: { ...this.state.messages, [roomId]: [...msgs, msg].slice(-100) },
          })
        }),
      ])
    }

    this.setState({
      rooms: [
        ...this.state.rooms.filter((r) => r.id !== roomId),
        { id: roomId, name: roomName, isPrivate: room.state.isPrivate },
      ],
      messages: { ...this.state.messages, [roomId]: room.state.messages },
    })
    return true
  }

  private get displayName(): string {
    return this.state.username || 'Anonymous'
  }

  protected override onMount(): void {
    // Numa volta de queda o estado já traz o nome da conta.
    if (this.state.username !== this.accountName) this.guestName = this.state.username
    this.chooseName()
  }

  /** O que a presença guardava era da pessoa anterior: diz de novo o nome desta. */
  protected override onAuthChange(): void {
    this.chooseName()
    this.announceName()
  }

  private get accountName(): string {
    const name = this.$auth.session?.name
    return typeof name === 'string' ? name : ''
  }

  /** Quem entrou com a conta tem o mesmo nome em todas as abas. */
  private chooseName(): void {
    this.state.username = this.accountName || this.guestName
  }

  private announceName(): void {
    for (const roomId of this.roomListeners.keys()) {
      this.$room(ChatRoom, roomId).presence.set({ name: this.displayName })
    }
  }

  /** `null`: não está digitando em sala nenhuma. */
  private showTyping(roomId: string | null): void {
    if (this.typing) {
      clearTimeout(this.typing.timer)
      if (this.typing.roomId !== roomId) this.$room(ChatRoom, this.typing.roomId).presence.set({ typing: false })
    }
    this.typing = null
    if (!roomId) return
    this.$room(ChatRoom, roomId).presence.set({ typing: true })
    this.typing = { roomId, timer: setTimeout(() => this.showTyping(null), TYPING_MS) }
  }

  /** A sala tem instância viva no servidor (mesmo vazia, dentro do prazo de 5 min). */
  private roomExists(roomId: string): boolean {
    return 'messages' in this.$room(ChatRoom, roomId).state
  }

  async createRoom(payload: { roomId: string; roomName: string; password?: string }) {
    const { roomId, roomName, password } = payload

    if (!roomId || !roomName) throw new Error('Informe o id e o nome da sala')
    if (roomId.length > 30 || roomName.length > 50) throw new Error('O id ou o nome da sala é longo demais')

    // Criar sobre uma sala existente deixaria trocar a senha e tomar a sala.
    // enterRoom registra a sala antes do primeiro await: duas criações
    // simultâneas não passam as duas por aqui.
    if (DEFAULT_CHAT_ROOMS.some((r) => r.id === roomId) || this.roomExists(roomId)) {
      return { success: false, error: 'Já existe uma sala com esse nome' }
    }
    if (!(await this.enterRoom(roomId, roomName))) {
      return { success: false, error: 'Não foi possível criar a sala' }
    }

    // Set password and creator (meta is server-only, never sent to clients)
    const room = this.$room(ChatRoom, roomId)
    const createdBy = this.displayName
    if (password) room.setPassword(password)
    room.meta.createdBy = createdBy

    // Register in the directory so all users can see it
    this.$room(DirectoryRoom, 'main').addRoom({ id: roomId, name: roomName, isPrivate: !!password, createdBy })

    this.setState({
      activeRoom: roomId,
      rooms: this.state.rooms.map((r) => (r.id === roomId ? { ...r, isPrivate: !!password } : r)),
    })

    return { success: true, roomId }
  }

  async joinRoom(payload: { roomId: string; roomName?: string; password?: string }) {
    const { roomId, roomName, password } = payload

    // Already in room? Just activate it
    if (!this.roomListeners.has(roomId)) {
      // Quem manda senha espera uma sala protegida que já existe: não criar uma pública.
      if (password && !this.roomExists(roomId)) {
        return { success: false, error: 'Esta sala não existe mais' }
      }
      if (!(await this.enterRoom(roomId, roomName || roomId, password))) {
        return { success: false, error: 'Senha incorreta' }
      }
    }

    this.state.activeRoom = roomId
    return { success: true, roomId }
  }

  async leaveRoom(payload: { roomId: string }) {
    const { roomId } = payload
    if (this.typing?.roomId === roomId) this.showTyping(null)

    // A limpeza vem depois do await: uma entrada pedida antes (clique duplo) ainda pode estar
    // terminando, e recolocaria a sala na lista sem o componente estar nela.
    await this.$room(ChatRoom, roomId).leave()
    this.roomListeners.get(roomId)?.forEach((fn) => fn())
    this.roomListeners.delete(roomId)

    // Update state
    const rooms = this.state.rooms.filter((r) => r.id !== roomId)
    const { [roomId]: _, ...restMessages } = this.state.messages

    this.setState({
      rooms,
      activeRoom: this.state.activeRoom === roomId ? rooms[0]?.id || null : this.state.activeRoom,
      messages: restMessages,
    })

    return { success: true }
  }

  /** Vazio volta para a lista de salas, no celular. */
  async switchRoom(payload: { roomId: string }) {
    if (payload.roomId && !this.roomListeners.has(payload.roomId)) throw new Error('Você não está nesta sala')
    this.state.activeRoom = payload.roomId || null
    return { success: true }
  }

  async sendMessage(payload: { text: string }) {
    const roomId = this.state.activeRoom
    if (!roomId) throw new Error('Nenhuma sala aberta')
    if (!this.roomListeners.has(roomId)) throw new Error('Você não está nesta sala')

    const text = payload.text?.trim()
    if (!text) throw new Error('Escreva a mensagem')

    // Use typed room's custom method — the chat:message event handler
    // (set up in joinRoom) updates component state for all members including sender
    const room = this.$room(ChatRoom, roomId)
    const message = room.addMessage(this.displayName, text)
    this.showTyping(null)

    return { success: true, message }
  }

  /** A tela chama enquanto a pessoa digita. Se ela parar de avisar, o aviso some sozinho. */
  async setTyping(payload: { typing: boolean }) {
    const roomId = this.state.activeRoom
    this.showTyping(payload.typing === true && roomId && this.roomListeners.has(roomId) ? roomId : null)
  }

  async setUsername(payload: { username: string }) {
    const username = payload.username?.trim()
    if (!username || username.length > 30) throw new Error('Nome inválido')
    this.state.username = username
    this.announceName()
    return { success: true }
  }

  destroy() {
    clearTimeout(this.typing?.timer)
    for (const fns of this.roomListeners.values()) fns.forEach((fn) => fn())
    this.roomListeners.clear()
    this.directoryUnsubs.forEach((fn) => fn())
    this.directoryUnsubs = []
    super.destroy()
  }
}
