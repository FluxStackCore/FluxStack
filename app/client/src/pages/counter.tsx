// Página /counter (file-based). Demo Live — React normal.
// O HTML sai com o estado inicial do CounterDemo; no navegador ele conecta e
// assume o estado do servidor. O LivePage cuida da conexão.
import { LivePage } from '../framework/LivePage'
import { CounterDemo } from '../live/CounterDemo'

export const title = 'Contadores'

export default function CounterPage() {
  return (
    <LivePage title="Contadores" description="Estado local, sala isolada e sala compartilhada em tempo real.">
      <CounterDemo />
    </LivePage>
  )
}
