// ENTRY SSR do FluxStack. Payload RSC -> HTML, com bootstrap do client.
import { createFromReadableStream } from '@vitejs/plugin-rsc/ssr'
import { renderToReadableStream } from 'react-dom/server.edge'
import type { RscPayload } from './payload'

/**
 * Resolve quando tudo que está fora de <Suspense> ficou pronto; o resto segue no
 * stream. Rejeita se essa parte falhar (erro, notFound() ou redirect()).
 */
export async function renderHtml(
  flight: ReadableStream<Uint8Array>,
  onError: (error: unknown) => string,
): Promise<ReadableStream<Uint8Array>> {
  const { root, formState } = await createFromReadableStream<RscPayload>(flight)
  const bootstrapScriptContent = await import.meta.viteRsc.loadBootstrapScriptContent('index')
  return renderToReadableStream(root, {
    bootstrapScriptContent,
    onError,
    formState: formState ?? null,
    // Trecho já pronto sai no lugar, qualquer que seja o tamanho. No padrão, acima de
    // ~12 KB o React o manda escondido no fim e depende de JS para mostrá-lo.
    progressiveChunkSize: Number.POSITIVE_INFINITY,
  })
}
