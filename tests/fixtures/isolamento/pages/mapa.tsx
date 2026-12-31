// Importa a tabela de rotas, que por sua vez importa esta página.
import { routes } from '@client/src/framework/routes'

export default function Mapa() {
  return <p>{routes.map(({ path }) => path).join(' ')}</p>
}
