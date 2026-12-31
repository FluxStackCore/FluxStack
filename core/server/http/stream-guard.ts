/**
 * Erro no meio de uma resposta enviada aos poucos (`async function*`, `ReadableStream`). O Elysia o engole e
 * termina a resposta como se estivesse completa. Aqui ele é registrado, e a conexão cai: quem baixa fica
 * sabendo que faltou parte.
 *
 * Quem formata os pedaços continua sendo o Elysia. `watchStream` só observa a origem deles, e `cutOnFailure`,
 * o corpo pronto.
 */
import type { RequestScope } from '@core/utils/request-scope'

type Step = IteratorResult<unknown, unknown>
interface Source {
  next: () => Promise<Step> | Step
}

const isSource = (value: unknown): value is Source =>
  typeof value === 'object' && value !== null && typeof (value as Partial<Source>).next === 'function'

/** Observa o que a rota devolveu, se for algo enviado aos poucos. `failed` recebe o erro uma vez. */
export function watchStream(value: unknown, scope: RequestScope, failed: (error: unknown) => void): void {
  const watch = (source: Source, started: boolean) => {
    const next = source.next.bind(source)
    source.next = async () => {
      try {
        const step = await next()
        started = true
        return step
      } catch (error) {
        // Nada saiu ainda: segue para o `onError` da rota, que responde 500.
        if (!started) throw error
        scope.stream = { error }
        failed(error)
        return { done: true, value: undefined }
      }
    }
    return source
  }

  if (isSource(value)) watch(value, false)
  else if (value instanceof ReadableStream) {
    const iterate = value[Symbol.asyncIterator].bind(value)
    // O Elysia só começa a ler um stream depois de mandar os cabeçalhos.
    value[Symbol.asyncIterator] = () => watch(iterate(), true) as ReturnType<typeof iterate>
  } else return
  scope.stream = {}
}

/** Repassa o corpo e, se a origem dele falhou, derruba a conexão em vez de encerrá-la. */
export function cutOnFailure(response: Response, scope: RequestScope): Response {
  const reader = scope.stream && response.body?.getReader()
  if (!reader) return response
  const body = new ReadableStream<Uint8Array>({
    async pull(controller) {
      try {
        const { done, value } = await reader.read()
        if (!done) return controller.enqueue(value)
        if (!scope.stream || !('error' in scope.stream)) return controller.close()
        // Erro logo no começo: antes de os cabeçalhos saírem, o Bun mandaria o que já tem como resposta completa.
        await new Promise((resolve) => setImmediate(resolve))
        controller.error(scope.stream.error)
      } catch (error) {
        controller.error(error)
      }
    },
    cancel: (reason) => reader.cancel(reason),
  })
  return new Response(body, response)
}
