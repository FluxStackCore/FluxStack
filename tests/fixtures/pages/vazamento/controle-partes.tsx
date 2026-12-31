// VAZA DE PROPÓSITO: a parte mostra o segredo de quem veio antes. Existe para provar que o teste de vazamento das
// partes pessoais (tests/integration/rsc/personal-leak.test.ts) acusa quando o dado de uma pessoa chega a outra.
import { pageRequest } from '@server/page'
import { personal } from '@client/src/framework/personal'

export const nav = false
export const cache = { tags: ['partes'] }

let previous = 'ninguém'

/** Guarda quem pediu agora e devolve quem pediu antes. */
function swap(current: string) {
  const shown = previous
  previous = current
  return shown
}

const Leaky = personal('vazamento-controle', () => (
  <b data-testid="controle">{swap(pageRequest().cookies.get('nome') ?? 'ninguém')}</b>
))

export default function Control() {
  return (
    <main>
      <p>render-1</p>
      <Leaky fallback="..." />
    </main>
  )
}
