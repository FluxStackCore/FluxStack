// LiveSharedCounter - Shared counter using typed CounterRoom
//
// All connected clients share the same counter value.
// New joiners see the current value from room state.

import { LiveComponent, type FluxStackWebSocket } from '@core/types/types'
import { CounterRoom } from './rooms/CounterRoom'

// Componente Cliente (Ctrl+Click para navegar)
import type { SharedCounterDemo as _Client } from '@client/src/live/SharedCounterDemo'

export class LiveSharedCounter extends LiveComponent<typeof LiveSharedCounter.defaultState> {
  static componentName = 'LiveSharedCounter'
  static publicActions = ['increment', 'decrement', 'reset'] as const
  // O cliente só muda o estado pelas actions.
  static updatableFields = []
  // O nome é escolhido na página, ao montar
  static mountFields = ['username']
  static defaultState = {
    username: '',
    count: 0,
    lastUpdatedBy: null as string | null,
    onlineCount: 0,
  }

  private counterUnsub: (() => void) | null = null
  private presenceUnsub: (() => void) | null = null

  constructor(
    initialState: Partial<typeof LiveSharedCounter.defaultState> = {},
    ws: FluxStackWebSocket,
    options?: { room?: string; userId?: string },
  ) {
    super(initialState, ws, options)

    // O valor que já está na sala. Depois do join(): com vários servidores, ele vem do Redis.
    const room = this.$room(CounterRoom, 'global')
    room
      .join()
      .then(() => {
        const { count, lastUpdatedBy, onlineCount } = room.state
        this.setState({ count, lastUpdatedBy, onlineCount })
      })
      .catch((err: unknown) => console.error('[LiveSharedCounter] falha ao entrar na sala:', err))

    // Listen for updates from other users
    this.counterUnsub = room.on('counter:updated', (data) => {
      this.setState({
        count: data.count,
        lastUpdatedBy: data.updatedBy,
      })
    })

    this.presenceUnsub = room.on('presence:changed', (data) => {
      this.setState({ onlineCount: data.onlineCount })
    })
  }

  async increment() {
    const room = this.$room(CounterRoom, 'global')
    const count = room.increment(this.state.username || 'Anonymous')
    return { success: true, count }
  }

  async decrement() {
    const room = this.$room(CounterRoom, 'global')
    const count = room.decrement(this.state.username || 'Anonymous')
    return { success: true, count }
  }

  async reset() {
    const room = this.$room(CounterRoom, 'global')
    const count = room.reset(this.state.username || 'Anonymous')
    return { success: true, count }
  }

  protected onDestroy() {
    this.counterUnsub?.()
    this.presenceUnsub?.()
  }
}
