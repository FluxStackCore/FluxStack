// VAZA DE PROPÓSITO: mostra o segredo de quem veio antes. Existe para provar que o teste de vazamento
// (tests/integration/rsc/page-leak.test.ts) acusa quando o dado de uma pessoa chega a outra.
import { pageRequest } from '@server/page'

export const nav = false
export const cache = false

let previous = 'ninguém'

/** Guarda quem pediu agora e devolve quem pediu antes. */
function swap(current: string) {
  const shown = previous
  previous = current
  return shown
}

export default function Control() {
  return <p data-testid="controle">{swap(pageRequest().cookies.get('nome') ?? 'ninguém')}</p>
}
