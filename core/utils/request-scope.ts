/**
 * O pedido em andamento, visível de qualquer lugar do código que o atende: o id que vai no log e na
 * resposta, a rota que o atendeu e as tarefas do `after()`.
 */
import { AsyncLocalStorage } from 'node:async_hooks'
import { processSingleton } from '@core/utils/process-singleton'

/** O que o `proxy` do projeto decidiu para um pedido que segue adiante (ver core/server/proxy.ts). */
export interface RuleOutcome {
  /** Para pôr na resposta. */
  headers?: Headers | undefined
  /** A regra olhou quem pediu. */
  personal: boolean
}

export interface RequestScope {
  readonly id: string
  readonly startedAt: number
  /** Padrão da rota (`/users/:id`), nunca o endereço pedido. */
  route?: string | undefined
  /** Já está no log de pedidos. */
  logged?: boolean
  /** O `proxy` já rodou. */
  rule?: RuleOutcome | undefined
  /** Algo falhou ao atendê-lo. */
  failed?: boolean
  /** A resposta já saiu. */
  sent: boolean
  /** O que roda depois dela. */
  readonly waiting: Array<() => void>
  /** Página enviada aos poucos: termina junto com o envio. */
  body?: Promise<void> | undefined
  /** A rota responde aos poucos; `error`, se falhou no meio. */
  stream?: { error?: unknown }
  /** Encerra o envio: quem pediu foi embora. */
  giveUp?: (() => void) | undefined
}

const storage = processSingleton('request-scope', () => new AsyncLocalStorage<RequestScope>())

/** Curto, para caber em toda linha de log, e sorteado, para não dizer quantos pedidos o site recebe. */
const newId = () => crypto.randomUUID().slice(-12)

export const newScope = (id = newId()): RequestScope => ({
  id,
  startedAt: performance.now(),
  sent: false,
  waiting: [],
})

/**
 * Roda fora de qualquer pedido. Use no timer que atende a todos (fila, limpeza): um timer enxerga o login e o id de
 * quem o ligou, e o trabalho de uma pessoa rodaria com o login de outra.
 */
export const outsideRequests = processSingleton('outside-requests', () => AsyncLocalStorage.snapshot())

export const currentScope = (): RequestScope | undefined => storage.getStore()

export const runInScope = <T>(scope: RequestScope, run: () => T): T => storage.run(scope, run)

function release(scope: RequestScope): void {
  scope.sent = true
  for (const start of scope.waiting.splice(0)) start()
}

/** A resposta está pronta. Se ela sai aos poucos, o que espera por ela espera o fim do envio. */
export function closeScope(scope: RequestScope): void {
  if (scope.body) void scope.body.then(() => release(scope))
  else release(scope)
}

/** Marca o fim do envio deste corpo, também quando quem pediu desiste no meio. */
export function untilSent(body: ReadableStream<Uint8Array>): ReadableStream<Uint8Array> {
  const scope = currentScope()
  if (!scope || scope.sent) return body
  const { promise, resolve: ended } = Promise.withResolvers<void>()
  scope.body = promise
  const reader = body.getReader()
  scope.giveUp = () => {
    ended()
    void reader.cancel().catch(() => {})
  }
  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      try {
        const { done, value } = await reader.read()
        if (!done) return controller.enqueue(value)
        controller.close()
      } catch (error) {
        controller.error(error)
      }
      ended()
    },
    cancel(reason) {
      ended()
      return reader.cancel(reason)
    },
  })
}
