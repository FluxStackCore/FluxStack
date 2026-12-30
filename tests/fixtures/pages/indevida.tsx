// Sem `cache = false`: a página iria para o cache com o nome de alguém. Precisa falhar para todos.
import { currentUser } from '@server/page'

export default async function Wrong() {
  return <p data-testid="nome">{(await currentUser())?.toJSON().name ?? 'ninguém'}</p>
}
