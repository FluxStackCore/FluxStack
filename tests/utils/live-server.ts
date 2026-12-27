/**
 * LiveServer REAL em memória, com um transporte WebSocket simulado que preserva
 * a ordem dos frames. Serve para testar componentes, salas e a tela do app
 * contra o servidor de verdade, inclusive queda de conexão (`net.drop()`).
 *
 * Fica fora de `*.test.ts` pelo mesmo motivo de `live-room-context.ts`.
 */
import { LiveServer } from '@fluxstack/live'
import type { GenericWebSocket, LiveRoomClass, LiveTransport } from '@fluxstack/live'
import { LiveConnection } from '@fluxstack/live-client'
import type { ClientTransport, ClientTransportHandlers } from '@fluxstack/live-client'

type LiveComponentClasses = NonNullable<ConstructorParameters<typeof LiveServer>[0]['components']>
type WsConfig = Parameters<LiveTransport['registerWebSocket']>[0]

export const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))

export async function until(check: () => unknown, what = 'condição', ms = 4000): Promise<void> {
  const start = Date.now()
  while (!check()) {
    if (Date.now() - start > ms) throw new Error(`tempo esgotado: ${what}`)
    await sleep(5)
  }
}

export class MemoryNet implements LiveTransport {
  private config: WsConfig | null = null
  private links: { drop: () => void }[] = []

  registerWebSocket(config: WsConfig): void {
    this.config = config
  }
  registerHttpRoutes(): void {}

  /** Derruba a conexão mais recente, como uma queda de rede. */
  drop(): void {
    this.links.at(-1)?.drop()
  }

  readonly client = (): ClientTransport => {
    const config = this.config
    if (!config) throw new Error('servidor não iniciado')
    let handlers: ClientTransportHandlers | null = null
    let state: 'idle' | 'connecting' | 'open' | 'closed' = 'idle'

    const close = (code = 1000, reason = '') => {
      if (state === 'closed') return
      state = 'closed'
      void config.onClose(socket, code, reason)
      handlers?.onClose(code, reason)
    }
    const socket = {
      get readyState() {
        return state === 'open' ? 1 : 3
      },
      remoteAddress: '127.0.0.1',
      data: undefined,
      send(data: string | ArrayBuffer | Uint8Array) {
        const copy = typeof data === 'string' ? data : new Uint8Array(data).slice().buffer
        setTimeout(() => {
          if (state === 'open') handlers?.onMessage(copy)
        }, 0)
      },
      close,
    } as unknown as GenericWebSocket

    this.links.push({ drop: () => close(1006, 'queda') })
    return {
      kind: 'memory',
      get isOpen() {
        return state === 'open'
      },
      get isConnecting() {
        return state === 'connecting'
      },
      open(h: ClientTransportHandlers) {
        handlers = h
        state = 'connecting'
        setTimeout(() => {
          if (state !== 'connecting') return
          state = 'open'
          h.onOpen()
          void config.onOpen(socket)
        }, 0)
      },
      send(data: string | ArrayBuffer) {
        if (state !== 'open') throw new Error('fechado')
        setTimeout(() => {
          void config.onMessage(socket, data, typeof data !== 'string')
        }, 0)
      },
      close,
    }
  }
}

export async function startLiveServer(components: LiveComponentClasses, rooms: LiveRoomClass[]) {
  const net = new MemoryNet()
  const server = new LiveServer({
    transport: net,
    components,
    rooms,
    stateSignature: { secret: 'segredo-de-teste-com-tamanho-suficiente', renewInterval: 20 },
  })
  await server.start()
  return { net, server }
}

export async function connectLive(net: MemoryNet): Promise<LiveConnection> {
  const conn = new LiveConnection({
    url: 'ws://app.test/api/live/ws',
    transport: net.client,
    heartbeatInterval: 60_000,
    reconnectInterval: 10,
  })
  await until(() => conn.state.connectionId, 'conexão')
  return conn
}
