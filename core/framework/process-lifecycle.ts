/**
 * O processo em produção: erros que ninguém tratou e o desligamento a cada deploy.
 */
import { describeError } from '@core/utils/describe-error'
import { devTools } from '@core/utils/dev-tools'
import { reportError } from '@core/server/monitoring'
import { ready } from '@core/server/ready'
import { logger } from '@core/utils/logger'

export interface ProcessLifecycleOptions {
  /** Para de aceitar conexões novas; as abertas continuam. */
  stopAccepting: () => void
  /** Encerra os plugins. Chama `drained` quando as conexões longas já foram fechadas. */
  stop: (drained: () => Promise<void>) => Promise<void>
  /** Pedidos ainda sendo respondidos. */
  pendingRequests: () => number
  /** Prazo de tudo; vencido, sai assim mesmo. */
  timeoutMs: number
}

export function handleProcessLifecycle(options: ProcessLifecycleOptions): void {
  let stopping = false

  const drained = async () => {
    while (options.pendingRequests() > 0) await Bun.sleep(25)
  }

  const shutdown = async (code: number): Promise<void> => {
    if (stopping) return
    stopping = true
    ready.stopping()
    const deadline = setTimeout(() => {
      logger.warn(
        `Desligar demorou mais de ${options.timeoutMs} ms: ${options.pendingRequests()} pedido(s) ficaram sem resposta`,
      )
      process.exit(code)
    }, options.timeoutMs)
    try {
      options.stopAccepting()
      await options.stop(drained)
    } catch (error) {
      logger.error(`Erro ao desligar: ${describeError(error)}`)
    }
    clearTimeout(deadline)
    process.exit(code)
  }

  for (const signal of ['SIGTERM', 'SIGINT'] as const) {
    process.on(signal, () => {
      if (stopping) process.exit(1) // segundo Ctrl+C: não quer esperar
      if (!devTools.current) logger.framework(`${signal} recebido: terminando os pedidos em andamento`)
      void shutdown(0)
    })
  }

  // Uma promessa esquecida estraga um pedido, não o servidor inteiro.
  process.on('unhandledRejection', (reason) => {
    reportError(reason, { source: 'process', name: 'promise sem await nem catch' })
  })
  // Aqui o estado do processo é incerto: sai em ordem, e o Docker ou o supervisor liga outro.
  process.on('uncaughtException', (error) => {
    reportError(error, { source: 'process', name: 'uncaught exception, shutting down' })
    void shutdown(1)
  })
}
