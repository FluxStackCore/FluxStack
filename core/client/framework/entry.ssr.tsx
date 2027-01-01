// ENTRY SSR do FluxStack. Payload RSC -> HTML, com bootstrap do client.
import { createFromReadableStream } from '@vitejs/plugin-rsc/ssr'
import { renderToReadableStream } from 'react-dom/server.edge'
import type { RscPayload } from './payload'

/** Um formulário com `useActionState` ou o código de um componente ficam prontos logo depois do resto. */
const ALMOST_READY_MS = 10

/**
 * Resolve quando tudo que está fora de <Suspense> ficou pronto; o resto segue no
 * stream. Rejeita se essa parte falhar (erro, notFound() ou redirect()).
 *
 * O que segue depois chega escondido no fim do HTML e depende de JavaScript para aparecer.
 * Por isso espera um instante por quem está quase pronto, ou por tudo, com `whole`.
 */
export async function renderHtml(
  flight: ReadableStream<Uint8Array>,
  onError: (error: unknown, info?: { componentStack?: string }) => string,
  whole = false,
): Promise<ReadableStream<Uint8Array>> {
  const { root, formState } = await createFromReadableStream<RscPayload>(flight)
  const bootstrapScriptContent = await import.meta.viteRsc.loadBootstrapScriptContent('index')
  const html = await renderToReadableStream(root, {
    bootstrapScriptContent,
    onError,
    formState: formState ?? null,
    // Trecho já pronto sai no lugar, qualquer que seja o tamanho. No padrão, acima de
    // ~12 KB o React o manda escondido no fim e depende de JS para mostrá-lo.
    progressiveChunkSize: Number.POSITIVE_INFINITY,
  })
  const ready = html.allReady.catch(() => {}) // a falha sai pelo próprio stream
  await (whole ? ready : Promise.race([ready, new Promise((resolve) => setTimeout(resolve, ALMOST_READY_MS))]))
  return html
}
