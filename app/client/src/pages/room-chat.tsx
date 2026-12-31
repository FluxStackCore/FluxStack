// Página /room-chat (file-based). Demo Live — React normal.
import { LivePage } from '../framework/LivePage'
import { RoomChatDemo } from '../live/RoomChatDemo'

export const title = 'Chat'

export default function RoomChatPage() {
  return (
    <LivePage title="Chat em salas" description="Chat com várias salas, usando o sistema $room.">
      <RoomChatDemo />
    </LivePage>
  )
}
