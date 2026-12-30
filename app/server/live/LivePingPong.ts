// LivePingPong - Demo de Binary Codec (msgpack)
//
// Demonstra o wire format binario do sistema de rooms.
// Client envia ping, server responde pong via room event (msgpack).
// Round-trip time calculado no client.

import { LiveComponent, type FluxStackWebSocket } from '@core/types/types'
import { PingRoom } from './rooms/PingRoom'

// Componente Cliente (Ctrl+Click para navegar)
import type { PingPongDemo as _Client } from '@client/src/live/PingPongDemo'

export class LivePingPong extends LiveComponent<typeof LivePingPong.defaultState> {
  static componentName = 'LivePingPong'
  static publicActions = ['ping'] as const
  // O cliente só muda o estado pelas actions.
  static updatableFields = []
  // O nome é escolhido na página, ao montar
  static mountFields = ['username']
  static defaultState = {
    username: '',
    onlineCount: 0,
    totalPings: 0,
    lastPingBy: null as string | null,
  }

  private unsubs: (() => void)[] = []

  constructor(
    initialState: Partial<typeof LivePingPong.defaultState> = {},
    ws: FluxStackWebSocket,
    options?: { room?: string; userId?: string },
  ) {
    super(initialState, ws, options)

    const room = this.$room(PingRoom, 'global')
    // Antes do join: a própria entrada também atualiza o contador.
    this.unsubs.push(room.on('presence:changed', ({ onlineCount }) => this.setState({ onlineCount })))
    room.join().catch((err: unknown) => console.error('[LivePingPong] falha ao entrar na sala:', err))

    // Sync room state on join
    this.setState({
      onlineCount: room.state.onlineCount,
      totalPings: room.state.totalPings,
      lastPingBy: room.state.lastPingBy,
    })

    // Listen for pong events (binary msgpack)
    this.unsubs.push(
      room.on('pong', (data) => {
        this.setState({
          totalPings: this.state.totalPings + 1,
          lastPingBy: data.from,
        })
      }),
    )
  }

  async ping(payload: { seq: number }) {
    const room = this.$room(PingRoom, 'global')
    const total = room.ping(this.state.username || 'Anonymous', payload.seq)
    return { success: true, total }
  }

  destroy() {
    this.unsubs.forEach((fn) => fn())
    this.unsubs = []
    super.destroy()
  }
}
