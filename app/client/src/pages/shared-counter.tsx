// Página /shared-counter (file-based). Demo Live — React normal.
import { LivePage } from '../framework/LivePage'
import { SharedCounterDemo } from '../live/SharedCounterDemo'

export const title = 'Compartilhado'

export default function SharedCounterPage() {
  return (
    <LivePage title="Sala global" description="Uma sala global sincroniza pessoas e estado entre abas.">
      <SharedCounterDemo />
    </LivePage>
  )
}
