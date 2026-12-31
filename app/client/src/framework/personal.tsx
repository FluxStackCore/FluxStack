// Uma parte da página feita para cada pessoa, dentro de uma página igual para todos e guardada em cache.
//
//   import { personal } from '../framework/personal'
//   import { currentUser } from '@server/page'
//
//   const Cart = personal('cart', async ({ currency }: { currency: string }) => {
//     const user = await currentUser() // só aqui dentro
//     return <a href="/carrinho">{await countItems(user, currency)} itens</a>
//   })
//
//   export const cache = { tags: ['produtos'] }
//   export default () => <><Produto /><Cart currency="BRL" fallback={<a href="/carrinho">Carrinho</a>} /></>
//
// A página guardada sai na hora, com o `fallback` no lugar. Só então o servidor monta esta parte, enxergando quem
// pediu (`currentUser()`, `pageRequest()`), e a manda no fim da mesma resposta. O que ela devolve nunca entra na
// cópia guardada. As props ficam no servidor, com a página: o navegador não escolhe nem a parte nem as props.
//
// Sem JavaScript a parte não aparece: o `fallback` precisa servir sozinho (um link para o carrinho, "Entrar").
// Numa página com `cache = false` não há o que esperar: a parte é montada junto, no lugar.
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import type { ReactNode } from 'react'
import { seesVisitor } from '@core/plugins/built-in/rsc/action-context'
import { currentScope, type PagePart } from '@core/plugins/built-in/rsc/scope'
import { PersonalPart } from './PersonalPart'

type Part = (props: object) => ReactNode | Promise<ReactNode>

/** As partes do app, pelo nome: é ele que a cópia guardada (e a do build) leva. `file`: de onde veio, em dev. */
const registry = new Map<string, { Component: Part; file: string | undefined }>()

/** O arquivo que chamou `personal()`. Em dev, salvar esse arquivo registra a parte de novo, e isso não é repetição. */
function callerFile(): string | undefined {
  const frame = new Error().stack?.split('\n')[4]
  return frame && /\(?([^()\s]+?)(?:\?[^:]*)?:\d+:\d+\)?$/.exec(frame.trim())?.[1]
}

/** Em dev: a parte ainda está no arquivo que a registrou? Movida ou apagada, o nome fica livre sem reiniciar. */
function stillThere(file: string, name: string): boolean {
  try {
    return readFileSync(file.replace(/^file:\/\/\/?/, ''), 'utf8').includes(name)
  } catch {
    return false
  }
}

function register(name: string, Component: Part): void {
  if (!name) throw new Error('personal(): informe o nome da parte, único no app')
  const file = import.meta.env.DEV ? callerFile() : undefined
  const known = registry.get(name)
  const again = import.meta.env.DEV && (!file || !known?.file || known.file === file || !stillThere(known.file, name))
  if (known && !again) {
    throw new Error(`personal('${name}'): já existe uma parte com este nome. O nome é único no app.`)
  }
  registry.set(name, { Component, file })
}

/** As props só com o que o JSON guarda, e com as chaves em ordem: `{a, b}` e `{b, a}` são a mesma parte. */
function plain(name: string, value: unknown, where: string): unknown {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return value
  if (typeof value === 'number' && Number.isFinite(value)) return value
  if (Array.isArray(value)) return value.map((item, index) => plain(name, item, `${where}[${index}]`))
  // `constructor.name` cobre objetos criados em outro contexto (vm, vitest). Um elemento do React é um objeto simples.
  if (typeof value === 'object' && value.constructor?.name === 'Object' && !('$$typeof' in value)) {
    const entries = Object.entries(value).filter(([, item]) => item !== undefined)
    return Object.fromEntries(
      entries.sort().map(([key, item]) => [key, plain(name, item, where ? `${where}.${key}` : key)]),
    )
  }
  throw new TypeError(
    `personal('${name}'): a prop \`${where}\` não é um dado simples. As props ficam guardadas com a página, então ` +
      'só texto, número, booleano, null, listas e objetos; o resto (elementos, funções, datas) a parte busca sozinha.',
  )
}

export function personal<Props extends object>(
  name: string,
  Component: (props: Props) => ReactNode | Promise<ReactNode>,
): (props: Props & { fallback?: ReactNode }) => ReactNode {
  register(name, Component as Part)
  return function Personal({ fallback, ...rest }) {
    // `Omit<Props & {...}, 'fallback'>` é Props, mas o TypeScript não conclui isso com um genérico.
    const props = rest as unknown as Props
    // Página com `cache = false`, ou dentro de outra parte: este render já é de quem pediu.
    if (seesVisitor()) return <Component {...props} />
    const scope = currentScope()
    if (scope?.data) {
      throw new Error(
        `personal('${name}') dentro de cached() ou cachedComponent(): o que eles guardam é igual para todos, ` +
          'e a parte ficaria com o `fallback` para sempre. Ponha a parte fora do trecho guardado.',
      )
    }
    const text = JSON.stringify(plain(name, props, ''))
    const part: PagePart = {
      id: `${name}:${createHash('sha256').update(text).digest('hex').slice(0, 12)}`,
      name,
      props: text,
    }
    scope?.parts.set(part.id, part)
    return <PersonalPart id={part.id} fallback={fallback} />
  }
}

/** O elemento de uma parte anotada na página; null se o app não tem mais essa parte (cópia de outro build). */
export function partElement({ name, props }: PagePart): ReactNode {
  const Component = registry.get(name)?.Component
  return Component ? <Component {...(JSON.parse(props) as object)} /> : null
}
