// PingRoom - Demo de Binary Codec (msgpack)
//
// Room de latencia para demonstrar mensagens binarias.
// Cada ping envia timestamp, o client calcula o round-trip.

import { LiveRoom } from '@fluxstack/live'
import type { RoomJoinContext, RoomLeaveContext } from '@fluxstack/live'

interface PingState {
  onlineCount: number
  totalPings: number
  lastPingBy: string | null
}

interface PingEvents {
  ping: { from: string; timestamp: number; seq: number }
  'presence:changed': { onlineCount: number }
  pong: { from: string; timestamp: number; seq: number; serverTime: number }
}

export class PingRoom extends LiveRoom<PingState, Record<string, never>, PingEvents> {
  static roomName = 'ping'
  // Só o servidor emite: sem isto, um membro da sala pode forjar estes eventos pelo navegador.
  static $options = { clientEvents: [] }
  static defaultState: PingState = { onlineCount: 0, totalPings: 0, lastPingBy: null }
  static defaultMeta = {}
  // codec defaults to 'msgpack' — binary wire format

  onJoin(_ctx: RoomJoinContext) {
    this.setOnline(this.state.onlineCount + 1)
  }

  onLeave(_ctx: RoomLeaveContext) {
    this.setOnline(Math.max(0, this.state.onlineCount - 1))
  }

  private setOnline(onlineCount: number) {
    this.setState({ onlineCount })
    this.emit('presence:changed', { onlineCount })
  }

  ping(username: string, seq: number) {
    const total = this.state.totalPings + 1
    this.setState({ totalPings: total, lastPingBy: username })
    this.emit('pong', { from: username, timestamp: Date.now(), seq, serverTime: Date.now() })
    return total
  }
}
