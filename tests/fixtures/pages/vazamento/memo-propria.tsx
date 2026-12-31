// O mesmo numa página montada para cada pessoa (`cache = false`).
import { me, Piece, suggestions } from './_quem'

export const nav = false
export const cache = false

export default async function OwnMemo() {
  return (
    <main>
      <p>render-1</p>
      <b>
        {`eu=${await me()}`} {await suggestions()} <Piece />
      </b>
    </main>
  )
}
