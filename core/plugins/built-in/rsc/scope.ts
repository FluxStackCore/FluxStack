/**
 * O que um render em andamento usou: tags e prazo dos dados guardados, e erros.
 *
 * O entry RSC roda num grafo de módulos separado do processo Elysia (runner do
 * Vite em dev, bundle próprio em produção), mas no mesmo processo. Por isso o
 * estado do cache fica em `globalThis`: os dois lados enxergam o mesmo objeto.
 */
import { AsyncLocalStorage } from 'node:async_hooks'
import { isControlFlow } from '../../../utils/control-flow'
import { processSingleton } from '../../../utils/process-singleton'

export { processSingleton }

/**
 * Uma parte da página montada para cada pessoa (ver framework/personal.tsx). `props` é texto: o que vem da
 * cópia guardada não é um objeto que o render de uma pessoa possa alterar para a seguinte.
 */
export interface PagePart {
  id: string
  name: string
  props: string
}

export interface CacheScope {
  /** Tags de todos os dados guardados que o render leu. */
  tags: Set<string>
  /** Menor prazo restante (s) entre esses dados; undefined = nenhum vence. */
  ttl: number | undefined
  /** false quando algo falhou: o resultado serve a quem pediu, mas não é guardado. */
  storable: boolean
  /** Erros de server components (o React os esconde dentro do stream) e de `cached()`. */
  errors: unknown[]
  /** Partes pessoais que o render deixou para depois: não entram no que é guardado. */
  parts: Map<string, PagePart>
  /** O que está sendo montado é um dado de `cached()` ou `cachedComponent()`, e não uma página. */
  data?: boolean
}

const storage = processSingleton('cache-scope', () => new AsyncLocalStorage<CacheScope>())

export const newScope = (): CacheScope => ({
  tags: new Set(),
  ttl: undefined,
  storable: true,
  errors: [],
  parts: new Map(),
})

export function runInScope<T>(scope: CacheScope, run: () => T): T {
  return storage.run(scope, run)
}

export function currentScope(): CacheScope | undefined {
  return storage.getStore()
}

/** O menor prazo; undefined e 0 significam "não vence". */
export function shorterTtl(a: number | undefined, b: number | undefined): number | undefined {
  if (!a) return b || undefined
  return b ? Math.min(a, b) : a
}

/**
 * Chamado pelo `onError` do render RSC: sem isto, a página que falhou dentro de um
 * Suspense (ou qualquer `.rsc`) sairia com status 200 e o erro ficaria guardado.
 * notFound() e redirect() também não são guardados, mas não contam como erro.
 */
export function reportRenderError(error: unknown): void {
  const scope = currentScope()
  if (!scope) return
  scope.storable = false
  if (!isControlFlow(error)) scope.errors.push(error)
}
