/**
 * LiveServer REAL em memória para os testes do app: é o `testLive` de
 * `@fluxstack/live-client/testing`, com os nomes que os testes daqui já usavam.
 * `net.client` é o transporte para a tela testada; `net.drop()` é uma queda de rede.
 *
 * Fica fora de `*.test.ts` pelo mesmo motivo de `live-room-context.ts`.
 */
import type { LiveRoomClass, LiveServer } from '@fluxstack/live'
import { LiveConnection } from '@fluxstack/live-client'
import type { ClientTransportFactory } from '@fluxstack/live-client'
import { testLive, until as waitUntil } from '@fluxstack/live-client/testing'

type LiveComponentClasses = NonNullable<ConstructorParameters<typeof LiveServer>[0]['components']>

export const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))

export const until = (check: () => unknown, what = 'condição', ms = 4000): Promise<void> => waitUntil(check, what, ms)

export interface MemoryNet {
  readonly client: ClientTransportFactory
  /** Derruba as conexões abertas, como uma queda de rede. */
  drop(): void
}

export async function startLiveServer(components: LiveComponentClasses, rooms: LiveRoomClass[]) {
  const live = await testLive({
    components,
    rooms,
    stateSignature: { secret: 'segredo-de-teste-com-tamanho-suficiente', renewInterval: 20 },
  })
  const net: MemoryNet = { client: live.transport, drop: () => live.drop() }
  return { net, server: live.server, live }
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
