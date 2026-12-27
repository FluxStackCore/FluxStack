// Renderiza uma página e descobre o resultado (200, 404, 500, redirect) ANTES de
// começar a enviar, para o status HTTP sair certo.
import { renderToReadableStream } from '@vitejs/plugin-rsc/rsc'
import { reportRenderError } from '@core/plugins/built-in/rsc/scope'
import { errorDigest, isControlFlow, isNotFound, notFoundError, parseRedirect } from './control-flow'
import { embedPayload, type RscPayload } from './payload'
import { RscDocument, segmentChain, type Outcome } from './RscRoot'
import type { ResolvedPage } from './routes'

export interface RenderOptions {
  /** 'rsc' = navegação do client: só o payload, sem HTML. */
  variant: 'html' | 'rsc'
  pluginHooksHash?: string
}

export type RenderResult =
  | { redirect: string; status: number }
  | { body: ReadableStream<Uint8Array>; status: number }

/** A tela mais próxima, de `from` para cima, que trata o erro. Lança o próprio erro se não houver. */
function outcomeFor(page: ResolvedPage, error: unknown, from: number): Outcome {
  const missing = isNotFound(error)
  const chain = segmentChain(page)
  for (let level = from; level >= 0; level--) {
    if (missing && chain[level]?.NotFound) return { status: 404, level }
    if (!missing && chain[level]?.ErrorPage) return { status: 500, level, error: publicError(error) }
  }
  throw error
}

/** O que o navegador pode saber de um erro do servidor. */
function publicError(error: unknown) {
  const detail = import.meta.env.DEV && error instanceof Error ? error.message : ''
  return { message: detail || 'Não foi possível montar esta página.', digest: errorDigest(error) }
}

/** Texto para o log. No build, o `stack` pode vir sem a mensagem (ou vazio). */
function describe(error: unknown): string {
  if (!(error instanceof Error)) return String(error)
  const { stack = '' } = error
  return stack.includes(error.message) ? stack : `${String(error)}\n${stack}`
}

/** Uma tentativa. Rejeita se a parte da página fora de <Suspense> falhar. */
async function attempt(page: ResolvedPage, outcome: Outcome, options: RenderOptions): Promise<ReadableStream<Uint8Array>> {
  const abort = new AbortController()

  // Erro real: vai inteiro para o log e só o código segue para o navegador.
  const logError = (error: unknown): string => {
    const known = errorDigest(error)
    if (known) return known
    const code = crypto.randomUUID().slice(0, 8)
    console.error(`[RSC] erro ${code} em ${page.pathname}: ${describe(error)}`)
    return code
  }
  // Mesmo depois do início do envio: a página não serve para o cache.
  const onError = (error: unknown): string => {
    if (abort.signal.aborted) return ''
    reportRenderError(error)
    return logError(error)
  }
  // O que falha só aqui é um client component dentro de <Suspense>: sai o fallback e o
  // navegador tenta de novo. A página continua boa para guardar.
  const onSsrError = (error: unknown): string => {
    if (abort.signal.aborted) return ''
    if (isControlFlow(error)) reportRenderError(error)
    return logError(error)
  }

  const payload: RscPayload = {
    root: <RscDocument page={page} outcome={outcome} pluginHooksHash={options.pluginHooksHash} />,
  }
  const [forSsr, flight] = renderToReadableStream(payload, { onError, signal: abort.signal }).tee()
  const ssr = await import.meta.viteRsc.loadModule<typeof import('./entry.ssr')>('ssr', 'index')

  if (options.variant === 'html') {
    try {
      return embedPayload(await ssr.renderHtml(forSsr, onSsrError), flight, () => abort.abort())
    } catch (error) {
      abort.abort()
      throw error
    }
  }

  // Navegação: o HTML só serve para saber o resultado antes de enviar. Um erro sem
  // digest é de um client component no SSR, que o navegador ainda pode mostrar.
  try {
    const html = await ssr.renderHtml(forSsr, (error) => errorDigest(error) ?? '')
    await html.cancel()
  } catch (error) {
    if (errorDigest(error)) {
      abort.abort()
      throw error
    }
  }
  return flight
}

export async function renderRoute(page: ResolvedPage, options: RenderOptions): Promise<RenderResult> {
  const deepest = segmentChain(page).length - 1
  let outcome = page.route ? { status: 200 } as Outcome : outcomeFor(page, notFoundError(), deepest)

  for (;;) {
    try {
      return { status: outcome.status, body: await attempt(page, outcome, options) }
    } catch (error) {
      const target = parseRedirect(error)
      if (target) return { redirect: target.url, status: target.status }
      // Falhou de novo: a tela usada também quebrou, ou o erro vem de um layout
      // acima dela. Sobe até uma que funcione; sem nenhuma, o erro é do chamador.
      const from = outcome.status === 200 ? deepest
        : outcome.status === 404 && !isNotFound(error) ? outcome.level
          : outcome.level - 1
      outcome = outcomeFor(page, error, from)
    }
  }
}
