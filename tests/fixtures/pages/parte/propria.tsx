// A mesma parte numa página montada para cada pessoa: sai no lugar, com a página.
import { Who } from './_partes'

export const nav = false
export const cache = false

export default function Own() {
  return (
    <div>
      <h1 data-testid="titulo">Própria</h1>
      <Who place="propria" fallback={<i data-testid="espera-propria">carregando</i>} />
    </div>
  )
}
