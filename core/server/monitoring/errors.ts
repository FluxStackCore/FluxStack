/** Um lugar só por onde passam os erros inesperados do servidor: log, contagem e o seu serviço de erros. */
import { describeError } from '@core/utils/describe-error'
import { devTools } from '@core/utils/dev-tools'
import { processSingleton } from '@core/utils/process-singleton'
import { currentScope } from '@core/utils/request-scope'
import { serverLog } from '@core/utils/server-log'
import { metrics } from './metrics'

export interface ErrorInfo {
  /** Onde aconteceu: rota, página, Server Action, Live Component, `after()`, tarefa ou fora de qualquer pedido. */
  source: 'route' | 'page' | 'action' | 'live' | 'after' | 'job' | 'process'
  /** Padrão da rota, `Componente.action` ou nome da tarefa. Sem o endereço pedido, que pode ter dado pessoal. */
  name?: string | undefined
  /** O mesmo id do log e do header `X-Request-Id`. */
  requestId?: string | undefined
  /** Código que a pessoa vê na tela de erro da página. */
  digest?: string | undefined
}

export type ErrorHandler = (error: unknown, info: ErrorInfo) => unknown

const state = processSingleton('errors', () => ({
  handlers: new Set<ErrorHandler>(),
  /** Envios em andamento: o desligamento espera por eles. */
  sending: new Set<Promise<void>>(),
}))

/**
 * Recebe todo erro inesperado do servidor. Em app/server/index.ts:
 *
 *   onError((error, { source, name, requestId }) => Sentry.captureException(error, { tags: { source, name, requestId } }))
 *
 * Devolve uma função que desliga.
 */
export function onError(handler: ErrorHandler): () => void {
  state.handlers.add(handler)
  return () => void state.handlers.delete(handler)
}

export function reportError(error: unknown, about: ErrorInfo): void {
  const scope = currentScope()
  const info = { ...about, name: about.name ?? scope?.route, requestId: about.requestId ?? scope?.id }
  metrics.countError(info.source)
  if (scope) scope.failed = true
  devTools.current?.report(error, info)
  const label = [info.source, info.name, info.digest && `código ${info.digest}`].filter(Boolean).join(' ')
  if (!devTools.current?.terminal) serverLog.error(`Erro em ${label}: ${describeError(error)}`)
  for (const handler of state.handlers) {
    const sending = (async () => handler(error, info))().then(
      () => {},
      (failure) => serverLog.error(`onError falhou: ${describeError(failure)}`),
    )
    state.sending.add(sending)
    void sending.then(() => state.sending.delete(sending))
  }
}

/** Espera os envios em andamento. */
export async function errorsSent(): Promise<void> {
  await Promise.all(state.sending)
}
