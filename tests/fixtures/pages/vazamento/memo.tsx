// Página guardada cuja parte pessoal memoriza quem pediu e depois lê dado guardado para todos; a própria página
// lê o mesmo dado, que vai para a cópia `public` (tests/integration/rsc/personal-leak.test.ts).
import { personal } from '@client/src/framework/personal'
import { me, Piece, suggestions } from './_quem'

export const nav = false
export const cache = { tags: ['memo'], revalidate: 1 }

const Part = personal('vazamento-memo', async () => (
  <b>
    {`eu=${await me()}`} {await suggestions()} <Piece />
  </b>
))

export default async function Memo() {
  return (
    <main>
      <p>render-1 {await suggestions()}</p>
      <Part fallback="..." />
    </main>
  )
}
