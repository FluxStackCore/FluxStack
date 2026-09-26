/**
 * Contexto de Live Components com o LiveRoomManager REAL + RoomRegistry.
 *
 * Fica fora de `*.test.ts` de propósito: o tsconfig exclui arquivos de teste,
 * então o vite-tsconfig-paths não aplica os aliases neles e `@fluxstack/live`
 * importado direto no teste resolve para outra cópia (dist) — diferente da que
 * o código do app usa (source). Importar por aqui garante a MESMA instância.
 */
import { LiveRoomManager, RoomEventBus, RoomRegistry, setLiveComponentContext } from '@fluxstack/live'
import type { GenericWebSocket, LiveRoomClass } from '@fluxstack/live'

type ContextInput = Parameters<typeof setLiveComponentContext>[0]

export function setupLiveRoomContext(roomClasses: LiveRoomClass[]): { roomManager: LiveRoomManager } {
  const roomEvents = new RoomEventBus()
  const roomManager = new LiveRoomManager(roomEvents)
  const registry = new RoomRegistry()
  for (const roomClass of roomClasses) registry.register(roomClass)
  roomManager.roomRegistry = registry

  const debuggerStub = { enabled: false, trackStateChange() {}, trackAction() {}, trackError() {} }
  setLiveComponentContext({ roomEvents, roomManager, debugger: debuggerStub } as unknown as ContextInput)
  return { roomManager }
}

export function createMockLiveWs(send: (data: unknown) => void = () => {}): GenericWebSocket {
  return {
    send,
    close() {},
    data: {
      connectionId: `conn-${Math.random().toString(36).slice(2)}`,
      components: new Map(),
      subscriptions: new Set(),
      connectedAt: new Date(),
    },
    remoteAddress: '127.0.0.1',
    readyState: 1,
  } as unknown as GenericWebSocket
}
