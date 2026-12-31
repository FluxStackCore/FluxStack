import { AsyncLocalStorage } from 'node:async_hooks'
import { processSingleton } from '@core/utils/process-singleton'
import { currentScope } from '@core/utils/request-scope'
import { reportError } from './monitoring/errors'

const pending = processSingleton('after', () => new Set<Promise<void>>())

/**
 * Roda depois que a resposta sair, sem fazer a pessoa esperar: registrar um acesso, avisar outro sistema.
 *
 *   after(() => registrarAcesso(user.id))
 *
 * Vale em rota, Server Action, página e action de Live Component. Um erro vai para o log e o `onError`. O
 * desligamento espera; uma queda do servidor perde. O que não pode se perder é tarefa: `defineJob`.
 */
export function after(task: () => unknown): void {
  const scope = currentScope()
  const run = AsyncLocalStorage.bind(async () => {
    try {
      await task()
    } catch (error) {
      reportError(error, { source: 'after' })
    }
  })
  const done = new Promise<void>((resolve) => {
    const start = () => void setImmediate(() => run().then(resolve))
    if (scope && !scope.sent) scope.waiting.push(start)
    else start()
  })
  pending.add(done)
  void done.then(() => pending.delete(done))
}

/** Espera as que faltam, inclusive as que elas mesmas criarem. */
export async function afterTasks(): Promise<void> {
  while (pending.size > 0) await Promise.all(pending)
}
