// Página HOME — rota / (file-based: app/client/src/pages/index.tsx)
// Componente React normal. Server component (sem Live) → 0 JS no client.
import { Welcome } from '../components/Welcome'

export const title = 'FluxStack'
export const nav = 'Início'

export default function HomePage() {
  return <Welcome />
}
