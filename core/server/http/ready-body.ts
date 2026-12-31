/** Uma página montada na hora quase sempre já terminou quando a resposta fica pronta. Enviá-la aos pedaços custa mais. */
import { MAX_AT_ONCE } from './compression'

/**
 * O corpo inteiro, se já está pronto e não é grande. O que ainda está sendo montado volta como stream, sem esperar por
 * ele nem perder o que já saiu.
 */
export async function takeReady(
  body: ReadableStream<Uint8Array>,
): Promise<Uint8Array<ArrayBuffer> | ReadableStream<Uint8Array>> {
  const reader = body.getReader()
  const chunks: Uint8Array[] = []
  let size = 0
  const late = new Promise<null>((resolve) => setImmediate(resolve, null))
  let next: ReturnType<typeof reader.read> | undefined
  while (size <= MAX_AT_ONCE) {
    next = reader.read()
    const step = await Promise.race([next.catch(() => null), late]) // uma falha é de quem ler o stream
    if (!step) break
    if (step.done) return Buffer.concat(chunks)
    chunks.push(step.value)
    size += step.value.byteLength
    next = undefined
  }
  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      const early = chunks.shift()
      if (early) return controller.enqueue(early)
      const { done, value } = await (next ?? reader.read())
      next = undefined
      if (done) controller.close()
      else controller.enqueue(value)
    },
    cancel: (reason) => reader.cancel(reason),
  })
}
