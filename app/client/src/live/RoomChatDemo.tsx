'use client'
import { useEffect, useReducer, useRef } from 'react'
import { Live } from '@/core/client'
import { LiveRoomChat } from '@server/live/LiveRoomChat'
import type { ChatRoom } from '@server/live/rooms/ChatRoom'
import { FaArrowLeft, FaLock, FaPlus, FaRightFromBracket } from 'react-icons/fa6'
import { DEFAULT_CHAT_ROOMS } from '@app/shared/chat-rooms'
import { Modal } from '../components/Modal'
import { useTabName } from '../hooks/useTabName'
import { liveErrorOf } from '../lib/live-errors'

interface ChatUIState {
  text: string
  error: string
  createModal: { open: boolean; name: string; password: string }
  passwordPrompt: { roomId: string; roomName: string; input: string } | null
}

type ChatUIAction =
  | { type: 'SET_TEXT'; text: string }
  | { type: 'RESTORE_TEXT'; text: string }
  | { type: 'SET_ERROR'; error: string }
  | { type: 'OPEN_CREATE_MODAL' }
  | { type: 'CLOSE_CREATE_MODAL' }
  | { type: 'UPDATE_CREATE_FORM'; name?: string; password?: string }
  | { type: 'OPEN_PASSWORD_PROMPT'; roomId: string; roomName: string }
  | { type: 'CLOSE_PASSWORD_PROMPT' }
  | { type: 'SET_PASSWORD_INPUT'; input: string }

function chatUIReducer(state: ChatUIState, action: ChatUIAction): ChatUIState {
  switch (action.type) {
    case 'SET_TEXT':
      return { ...state, text: action.text }
    case 'RESTORE_TEXT':
      // A mensagem não foi: volta ao campo, sem apagar o que já foi digitado depois.
      return { ...state, text: state.text || action.text }
    case 'SET_ERROR':
      return { ...state, error: action.error }
    case 'OPEN_CREATE_MODAL':
      return { ...state, createModal: { open: true, name: '', password: '' } }
    case 'CLOSE_CREATE_MODAL':
      return { ...state, createModal: { open: false, name: '', password: '' } }
    case 'UPDATE_CREATE_FORM':
      return {
        ...state,
        createModal: {
          ...state.createModal,
          name: action.name ?? state.createModal.name,
          password: action.password ?? state.createModal.password,
        },
      }
    case 'OPEN_PASSWORD_PROMPT':
      return { ...state, passwordPrompt: { roomId: action.roomId, roomName: action.roomName, input: '' } }
    case 'CLOSE_PASSWORD_PROMPT':
      return { ...state, passwordPrompt: null }
    case 'SET_PASSWORD_INPUT':
      return state.passwordPrompt
        ? { ...state, passwordPrompt: { ...state.passwordPrompt, input: action.input } }
        : state
    default:
      return state
  }
}

const initialUIState: ChatUIState = {
  text: '',
  error: '',
  createModal: { open: false, name: '', password: '' },
  passwordPrompt: null,
}

function randomName(): string {
  const prefix = ['Edge', 'Core', 'Live', 'Flux', 'Node'][Math.floor(Math.random() * 5)]
  return `${prefix}-${Math.floor(Math.random() * 100)}`
}

/** De quanto em quanto tempo avisar que a digitação continua (o servidor esquece depois de 4 s). */
const TYPING_NOTICE_MS = 2000

function typingText(names: string[]): string {
  if (names.length === 0) return ''
  if (names.length === 1) return `${names[0]} está digitando…`
  if (names.length === 2) return `${names[0]} e ${names[1]} estão digitando…`
  return `${names.length} pessoas estão digitando…`
}

export function RoomChatDemo() {
  const [ui, dispatch] = useReducer(chatUIReducer, initialUIState)
  const messagesRef = useRef<HTMLDivElement>(null)
  const typingNoticeRef = useRef(0)

  const defaultUsername = useTabName('room-chat:name', randomName)

  const chat = Live.use(LiveRoomChat, {
    initialState: { ...LiveRoomChat.defaultState, username: defaultUsername },
  })

  // Sem componente no servidor (ainda conectando ou queda), as actions são recusadas.
  const mounted = chat.$ready
  const activeRoom = chat.$state.activeRoom
  const activeMessages = activeRoom ? chat.$state.messages[activeRoom] || [] : []
  // Quem está na sala. A tela é redesenhada quando alguém entra, sai ou digita.
  const people = activeRoom ? chat.$room<ChatRoom>(`chat:${activeRoom}`).presence : []
  const typingNow = typingText(people.filter((p) => p.typing && !p.me).map((p) => p.name ?? 'Alguém'))
  const joinedRoomIds = chat.$state.rooms.map((r) => r.id)
  const joinedRoomsMap = new Map(chat.$state.rooms.map((r) => [r.id, r]))
  const customRooms = chat.$state.customRooms || []
  const allRooms = [
    ...DEFAULT_CHAT_ROOMS.map((r) => ({
      ...r,
      isPrivate: joinedRoomsMap.get(r.id)?.isPrivate ?? false,
      createdBy: '',
    })),
    ...customRooms
      .filter((r) => !DEFAULT_CHAT_ROOMS.some((d) => d.id === r.id))
      .map((r) => ({ id: r.id, name: r.name, isPrivate: r.isPrivate, createdBy: r.createdBy })),
  ]

  // biome-ignore lint/correctness/useExhaustiveDependencies: rola a cada mensagem nova
  useEffect(() => {
    // Só a lista: scrollIntoView rolaria também a página, tirando a pessoa de onde ela está.
    const list = messagesRef.current
    if (list) list.scrollTop = list.scrollHeight
  }, [activeMessages.length])

  useEffect(() => {
    if (!ui.error) return
    const timeout = setTimeout(() => dispatch({ type: 'SET_ERROR', error: '' }), 3000)
    return () => clearTimeout(timeout)
  }, [ui.error])

  /** Roda a action e mostra na tela o erro que o servidor devolver. */
  const run = async <T,>(action: () => Promise<T>): Promise<T | undefined> => {
    try {
      return await action()
    } catch (error) {
      dispatch({ type: 'SET_ERROR', error: liveErrorOf(error) })
      return undefined
    }
  }

  const handleJoinRoom = async (roomId: string, roomName: string, isPrivate?: boolean) => {
    if (joinedRoomIds.includes(roomId)) {
      await run(() => chat.switchRoom({ roomId }))
      return
    }

    if (isPrivate) {
      dispatch({ type: 'OPEN_PASSWORD_PROMPT', roomId, roomName })
      return
    }

    const result = await run(() => chat.joinRoom({ roomId, roomName }))
    if (result && !result.success) {
      dispatch({ type: 'OPEN_PASSWORD_PROMPT', roomId, roomName })
    }
  }

  const handlePasswordSubmit = async () => {
    if (!ui.passwordPrompt) return
    const { roomId, roomName, input } = ui.passwordPrompt
    const result = await run(() => chat.joinRoom({ roomId, roomName, password: input }))
    if (!result) return
    if (!result.success) {
      dispatch({ type: 'SET_ERROR', error: result.error || 'Senha incorreta' })
    } else {
      dispatch({ type: 'CLOSE_PASSWORD_PROMPT' })
    }
  }

  const handleCreateRoom = async () => {
    const name = ui.createModal.name.trim()
    if (!name) return
    const roomId = name
      .toLowerCase()
      .replace(/\s+/g, '-')
      .replace(/[^a-z0-9-]/g, '')
    if (!roomId) return

    const password = ui.createModal.password || undefined
    const result = await run(() => chat.createRoom({ roomId, roomName: name, password }))
    if (!result) return
    if (!result.success) {
      dispatch({ type: 'SET_ERROR', error: result.error || 'Não foi possível criar a sala' })
    } else {
      dispatch({ type: 'CLOSE_CREATE_MODAL' })
    }
  }

  const handleTextChange = (text: string) => {
    dispatch({ type: 'SET_TEXT', text })
    if (!mounted) return
    const typing = text.trim() !== ''
    const now = Date.now()
    if (typing ? now - typingNoticeRef.current < TYPING_NOTICE_MS : typingNoticeRef.current === 0) return
    typingNoticeRef.current = typing ? now : 0
    // Só um aviso: se não chegar, ninguém perde nada.
    chat.setTyping({ typing }).catch(() => {})
  }

  const handleSendMessage = async () => {
    if (!mounted || !ui.text.trim() || !activeRoom) return
    typingNoticeRef.current = 0
    const { text } = ui
    // Esvazia antes de enviar: o que for digitado durante o envio já é a próxima mensagem.
    dispatch({ type: 'SET_TEXT', text: '' })
    const sent = await run(() => chat.sendMessage({ text }))
    if (!sent) dispatch({ type: 'RESTORE_TEXT', text })
  }

  return (
    <div className="relative flex h-[720px] max-h-[max(85dvh,420px)] w-full max-w-5xl overflow-hidden rounded-lg border border-white/10 bg-[#07070b]/90 shadow-2xl shadow-black/20">
      <aside
        className={`${activeRoom ? 'hidden md:flex' : 'flex'} w-full flex-col border-white/10 bg-black/25 md:w-72 md:border-r`}
      >
        <div className="border-b border-white/10 p-4">
          <div className="flex items-center justify-between gap-3">
            <div>
              <h2 className="text-lg font-semibold text-white">Salas</h2>
              <p className="mt-1 text-xs text-gray-400">{joinedRoomIds.length} joined rooms</p>
            </div>
            <span
              role="status"
              className={`inline-flex items-center gap-2 rounded-full border px-2.5 py-1 text-xs ${
                chat.$connected
                  ? 'border-emerald-400/25 bg-emerald-400/10 text-emerald-200'
                  : 'border-red-400/25 bg-red-400/10 text-red-200'
              }`}
            >
              <span className={`h-1.5 w-1.5 rounded-full ${chat.$connected ? 'bg-emerald-300' : 'bg-red-300'}`} />
              {chat.$connected ? 'Ao vivo' : 'Sem conexão'}
            </span>
          </div>

          <div className="mt-4 rounded-lg border border-white/10 bg-white/[0.025] px-3 py-2">
            <p className="text-xs text-gray-400">Você é</p>
            <p className="mt-1 font-mono text-sm text-gray-200">{chat.$state.username || '...'}</p>
          </div>
        </div>

        <div className="flex-1 overflow-auto p-3">
          <button
            onClick={() => dispatch({ type: 'OPEN_CREATE_MODAL' })}
            className="mb-3 inline-flex h-10 w-full items-center justify-center gap-2 rounded-lg border border-theme-active bg-theme-muted text-sm font-semibold text-theme transition hover:shadow-theme"
          >
            <FaPlus className="h-3.5 w-3.5" />
            Criar sala
          </button>

          <div className="space-y-1">
            {allRooms.map((room) => {
              const isJoined = joinedRoomIds.includes(room.id)
              const isActive = activeRoom === room.id

              return (
                <div key={room.id} className="flex items-center gap-1">
                  <button
                    disabled={!mounted}
                    onClick={() => handleJoinRoom(room.id, room.name, room.isPrivate && !isJoined ? true : undefined)}
                    aria-current={isActive ? 'true' : undefined}
                    className={`flex min-w-0 flex-1 items-center rounded-lg px-3 py-2 text-left transition ${
                      isActive
                        ? 'bg-white text-black'
                        : isJoined
                          ? 'bg-white/[0.055] text-gray-200 hover:bg-white/[0.08]'
                          : 'text-gray-400 hover:bg-white/[0.04] hover:text-gray-300'
                    }`}
                  >
                    <span className="min-w-0">
                      <span className="flex items-center gap-2">
                        {room.isPrivate && <FaLock className="h-3 w-3 shrink-0" />}
                        <span className="truncate text-sm font-medium">{room.name}</span>
                      </span>
                      {room.createdBy && (
                        <span className="mt-0.5 block truncate text-xs opacity-60">by {room.createdBy}</span>
                      )}
                    </span>
                  </button>
                  {isJoined && !isActive && (
                    <button
                      onClick={() => run(() => chat.leaveRoom({ roomId: room.id }))}
                      disabled={!mounted}
                      aria-label={`Sair de ${room.name}`}
                      className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-red-300 transition hover:bg-white/[0.08] disabled:opacity-50"
                    >
                      <FaRightFromBracket className="h-3 w-3" />
                    </button>
                  )}
                </div>
              )
            })}
          </div>
        </div>
      </aside>

      <section className={`${!activeRoom ? 'hidden md:flex' : 'flex'} min-w-0 flex-1 flex-col`}>
        {activeRoom ? (
          <>
            <header className="flex items-center justify-between gap-4 border-b border-white/10 px-4 py-3">
              <div className="flex min-w-0 items-center gap-3">
                <button
                  onClick={() => run(() => chat.switchRoom({ roomId: '' }))}
                  className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-white/10 bg-white/[0.03] text-gray-300 md:hidden"
                  aria-label="Voltar para as salas"
                >
                  <FaArrowLeft className="h-3.5 w-3.5" />
                </button>
                <div className="min-w-0">
                  <h3 className="flex items-center gap-2 truncate text-sm font-semibold text-white">
                    {joinedRoomsMap.get(activeRoom)?.isPrivate && <FaLock className="h-3 w-3 text-theme" />}
                    {joinedRoomsMap.get(activeRoom)?.name || activeRoom}
                  </h3>
                  <p className="mt-0.5 text-xs text-gray-400">
                    {people.length} online · {activeMessages.length} mensagens
                  </p>
                </div>
              </div>
              <button
                onClick={() => run(() => chat.leaveRoom({ roomId: activeRoom }))}
                className="rounded-lg border border-red-400/20 bg-red-400/10 px-3 py-2 text-sm font-medium text-red-200 transition hover:bg-red-400/15"
              >
                Sair
              </button>
            </header>

            <ul
              aria-label="Pessoas nesta sala"
              className="flex max-h-20 shrink-0 flex-wrap gap-1.5 overflow-auto border-b border-white/10 px-4 py-2"
            >
              {people.map((person) => (
                <li
                  key={person.id}
                  className="inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-white/[0.03] px-2.5 py-1 text-xs text-gray-200"
                >
                  <span
                    className={`h-1.5 w-1.5 rounded-full ${person.typing ? 'bg-theme motion-safe:animate-pulse' : 'bg-emerald-300'}`}
                  />
                  {person.name}
                  {person.me && <span className="text-gray-400">(você)</span>}
                  {person.tabs > 1 && <span className="text-gray-400">{person.tabs} tabs</span>}
                </li>
              ))}
            </ul>

            <div
              ref={messagesRef}
              role="log"
              aria-label="Mensagens"
              tabIndex={0}
              className="flex-1 overflow-auto p-4 motion-safe:scroll-smooth"
            >
              {activeMessages.length === 0 ? (
                <div className="flex h-full items-center justify-center text-center">
                  <div>
                    <p className="text-lg font-medium text-white">Nenhuma mensagem ainda</p>
                    <p className="mt-2 text-sm text-gray-400">Escreva a primeira mensagem desta sala.</p>
                  </div>
                </div>
              ) : (
                <div className="space-y-3">
                  {activeMessages.map((msg) => {
                    const mine = msg.user === chat.$state.username
                    return (
                      <div key={msg.id} className={`flex flex-col ${mine ? 'items-end' : 'items-start'}`}>
                        <div
                          className={`max-w-[85%] rounded-lg border px-4 py-2 ${
                            mine
                              ? 'border-theme-active bg-theme-muted text-white'
                              : 'border-white/10 bg-white/[0.055] text-gray-200'
                          }`}
                        >
                          <p className="mb-1 text-xs text-gray-400">{msg.user}</p>
                          <p className="text-sm leading-6">{msg.text}</p>
                        </div>
                        <span className="mt-1 text-xs text-gray-400">
                          {new Date(msg.timestamp).toLocaleTimeString()}
                        </span>
                      </div>
                    )
                  })}
                </div>
              )}
            </div>

            <footer className="border-t border-white/10 p-3">
              <p data-testid="typing" className="mb-1 h-4 truncate text-xs text-gray-400">
                {typingNow}
              </p>
              <div className="flex gap-2">
                <input
                  value={ui.text}
                  onChange={(e) => handleTextChange(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.shiftKey) {
                      e.preventDefault()
                      handleSendMessage()
                    }
                  }}
                  placeholder="Escreva uma mensagem..."
                  aria-label="Mensagem"
                  className="min-w-0 flex-1 input-theme"
                />
                <button
                  onClick={handleSendMessage}
                  disabled={!mounted || !ui.text.trim()}
                  className="h-11 rounded-lg bg-white px-5 text-sm font-semibold text-black transition hover:bg-gray-200 disabled:opacity-50"
                >
                  Enviar
                </button>
              </div>
            </footer>
          </>
        ) : (
          <div className="flex flex-1 items-center justify-center text-center">
            <div>
              <p className="text-lg font-medium text-white">Escolha uma sala</p>
              <p className="mt-2 text-sm text-gray-400">Entre numa das salas prontas ou crie uma com senha.</p>
            </div>
          </div>
        )}
      </section>

      {ui.error && !ui.createModal.open && !ui.passwordPrompt && (
        <div
          role="alert"
          className="absolute left-1/2 top-4 z-50 -translate-x-1/2 rounded-lg border border-red-400/20 bg-red-500/90 px-4 py-2 text-sm text-white shadow-lg"
        >
          {ui.error}
        </div>
      )}

      {ui.createModal.open && (
        <Modal title="Criar sala" onClose={() => dispatch({ type: 'CLOSE_CREATE_MODAL' })}>
          <div className="mt-4 space-y-3">
            <label className="block">
              <span className="mb-1 block text-xs text-gray-400">Nome da sala</span>
              <input
                value={ui.createModal.name}
                onChange={(e) => dispatch({ type: 'UPDATE_CREATE_FORM', name: e.target.value })}
                placeholder="Time de produto"
                className="w-full input-theme"
                onKeyDown={(e) => {
                  if (e.key === 'Enter') handleCreateRoom()
                }}
              />
            </label>
            <label className="block">
              <span className="mb-1 block text-xs text-gray-400">Senha (opcional)</span>
              <input
                type="password"
                value={ui.createModal.password}
                onChange={(e) => dispatch({ type: 'UPDATE_CREATE_FORM', password: e.target.value })}
                placeholder="Deixe vazio para uma sala pública"
                className="w-full input-theme"
                onKeyDown={(e) => {
                  if (e.key === 'Enter') handleCreateRoom()
                }}
              />
            </label>
            <div className="grid grid-cols-2 gap-2 pt-2">
              <button
                onClick={() => dispatch({ type: 'CLOSE_CREATE_MODAL' })}
                className="h-10 rounded-lg border border-white/10 bg-white/[0.03] text-sm text-gray-300"
              >
                Cancelar
              </button>
              <button
                onClick={handleCreateRoom}
                disabled={!mounted || !ui.createModal.name.trim()}
                className="h-10 rounded-lg bg-white text-sm font-semibold text-black disabled:opacity-50"
              >
                Criar
              </button>
            </div>
          </div>
          {ui.error && (
            <p role="alert" className="mt-3 text-sm text-red-300">
              {ui.error}
            </p>
          )}
        </Modal>
      )}

      {ui.passwordPrompt && (
        <Modal title="Sala protegida" onClose={() => dispatch({ type: 'CLOSE_PASSWORD_PROMPT' })}>
          <p className="mt-1 text-sm text-gray-400">{ui.passwordPrompt.roomName} requires a password.</p>
          <input
            type="password"
            value={ui.passwordPrompt.input}
            onChange={(e) => dispatch({ type: 'SET_PASSWORD_INPUT', input: e.target.value })}
            placeholder="Senha"
            aria-label="Senha"
            className="mt-4 w-full input-theme"
            onKeyDown={(e) => {
              if (e.key === 'Enter') handlePasswordSubmit()
            }}
          />
          <div className="mt-4 grid grid-cols-2 gap-2">
            <button
              onClick={() => dispatch({ type: 'CLOSE_PASSWORD_PROMPT' })}
              className="h-10 rounded-lg border border-white/10 bg-white/[0.03] text-sm text-gray-300"
            >
              Cancelar
            </button>
            <button
              onClick={handlePasswordSubmit}
              disabled={!mounted || !ui.passwordPrompt.input}
              className="h-10 rounded-lg bg-white text-sm font-semibold text-black disabled:opacity-50"
            >
              Entrar
            </button>
          </div>
          {ui.error && (
            <p role="alert" className="mt-3 text-sm text-red-300">
              {ui.error}
            </p>
          )}
        </Modal>
      )}
    </div>
  )
}
