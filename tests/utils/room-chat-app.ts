/** Tela do chat ligada a um LiveServer em memória (ver room-chat-screen.test.ts). */
import { createElement } from 'react'
import { LiveComponentsProvider } from '@fluxstack/live/react'
import { RoomChatDemo } from '@client/src/live/RoomChatDemo'
import { LiveRoomChat } from '@server/live/LiveRoomChat'
import { ChatRoom } from '@server/live/rooms/ChatRoom'
import { DirectoryRoom } from '@server/live/rooms/DirectoryRoom'
import { startLiveServer, type MemoryNet } from './live-server'

export async function startChatServer() {
  const { net, server } = await startLiveServer([LiveRoomChat], [ChatRoom, DirectoryRoom])
  return { net, server, mounted: () => server.registry.getStats().components }
}

export function ChatApp({ net }: { net: MemoryNet }) {
  return createElement(LiveComponentsProvider, {
    url: 'ws://app.test/api/live/ws',
    transport: net.client,
    reconnectInterval: 50,
    children: createElement(RoomChatDemo),
  })
}
