// Igual para todos, com partes de cada pessoa.
import { addToBasket } from './_actions'
import { Risky, Who } from './_partes'

export const nav = false
export const cache = { tags: ['parte'] }

export default function WithParts() {
  return (
    <div>
      <h1 data-testid="titulo">Loja</h1>
      <Who place="pagina" fallback={<i data-testid="espera-pagina">carregando</i>} />
      <Risky fallback={<i data-testid="espera-arriscada">sem a parte</i>} />
      <form action={addToBasket}>
        <button type="submit">Pôr na cesta</button>
      </form>
    </div>
  )
}
