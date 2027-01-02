// Renderiza uma página e descobre o resultado (200, 404, 500, redirect) ANTES de
// começar a enviar, para o status HTTP sair certo.
import * as React from 'react'
import { renderToReadableStream } from '@vitejs/plugin-rsc/rsc'
import { appConfig } from '../../config/system/index'
import { LOGIN_COOKIE } from '../../utils/login-cookie'
import { outsideAction, pageRequest, pageVisitor, type Visitor } from '../../plugins/built-in/rsc/action-context'
import { onPage } from '../../utils/page-language'
import { devTools } from '../../utils/dev-tools'
import { newScope, reportRenderError, runInScope, type PagePart } from '../../plugins/built-in/rsc/scope'
import { reportError } from '../../server/monitoring/errors'
import { errorDigest, isControlFlow, isNotFound, notFoundError, parseRedirect } from './control-flow'
import { embedPayload, rowScript, type PageParts, type RscPayload } from './payload'
import { partElement } from './personal'
import { RscDocument, segmentChain, type Outcome } from './RscRoot'
import { resolvePage, type ResolvedPage } from './routes'
import { textsIn } from './texts'

export interface RenderOptions {
  /** 'rsc' = navegação do client: só o payload, sem HTML. */
  variant: 'html' | 'rsc'
  /** Espera tudo ficar pronto: a página vai para o cache, não para alguém. */
  whole?: boolean
  /** Vem de uma Server Action: vai junto com a página. */
  extra?: Omit<RscPayload, 'root'>
  /** Quem pediu. Só a página com `cache = false` o enxerga. */
  visitor?: Visitor
  /** Endereço da página, se não for o do pedido. */
  url?: URL
  /** Já começa pela tela deste erro (ou notFound()), em vez da página. */
  failure?: unknown
  /** Argumentos que o navegador guardou para si e que podem voltar no resultado. */
  temporaryReferences?: unknown
}

export type RenderResult = { redirect: string; status: number } | { body: ReadableStream<Uint8Array>; status: number }

/** A tela mais próxima, de `from` para cima, que trata o erro. Lança o próprio erro se não houver. */
function outcomeFor(page: ResolvedPage, error: unknown, from: number): Outcome {
  const missing = isNotFound(error)
  const chain = segmentChain(page)
  for (let level = from; level >= 0; level--) {
    if (missing && chain[level]?.NotFound) return { status: 404, level }
    if (!missing && chain[level]?.ErrorPage)
      return { status: 500, level, error: publicError(error, textsIn(page.lang ?? appConfig.lang).notBuilt) }
  }
  throw error
}

/** O que o navegador pode saber de um erro do servidor. */
export function publicError(error: unknown, generic: string) {
  const detail = import.meta.env.DEV && error instanceof Error ? error.message : ''
  return { message: detail || generic, digest: errorDigest(error) }
}

/** O erro vai inteiro para o log e o `onError`; o código devolvido é o que o navegador recebe. */
export function logError(error: unknown, name: string, source: 'page' | 'action' = 'page'): string {
  const digest = crypto.randomUUID().slice(0, 8)
  reportError(error, { source, name, digest })
  return digest
}

/** Uma tentativa. Rejeita se a parte da página fora de <Suspense> falhar. */
async function attempt(
  page: ResolvedPage,
  outcome: Outcome,
  options: RenderOptions,
): Promise<ReadableStream<Uint8Array>> {
  const abort = new AbortController()

  const report = (error: unknown): string => errorDigest(error) ?? logError(error, page.route?.path ?? page.pathname)
  // Mesmo depois do início do envio: a página não serve para o cache.
  const onError = (error: unknown): string => {
    if (abort.signal.aborted) return ''
    // O nome do componente some junto com a pilha: só aqui o React ainda sabe qual era.
    if (import.meta.env.DEV) devTools.current?.drawing(error, React.captureOwnerStack?.())
    reportRenderError(error)
    return report(error)
  }
  // O que falha só aqui é um client component dentro de <Suspense>: sai o fallback e o
  // navegador tenta de novo. A página continua boa para guardar.
  const onSsrError = (error: unknown, info?: { componentStack?: string }): string => {
    if (abort.signal.aborted) return ''
    if (import.meta.env.DEV) devTools.current?.drawing(error, info?.componentStack)
    if (isControlFlow(error)) reportRenderError(error)
    return report(error)
  }

  const payload: RscPayload = {
    root: <RscDocument page={page} outcome={outcome} />,
    ...options.extra,
  }
  const [forSsr, flight] = renderToReadableStream(payload, {
    onError,
    signal: abort.signal,
    temporaryReferences: options.temporaryReferences,
  }).tee()
  const ssr = await import.meta.viteRsc.loadModule<typeof import('./entry.ssr')>('ssr', 'index')

  if (options.variant === 'html') {
    try {
      return embedPayload(await ssr.renderHtml(forSsr, onSsrError, options.whole), flight, () => abort.abort())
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

/** Location do redirect; no mesmo site fica só o caminho (o servidor não sabe o host público). */
export function resolveLocation(target: string, from: string): string {
  const url = new URL(target, from)
  return url.origin === new URL(from).origin ? url.pathname + url.search + url.hash : url.href
}

export function renderRoute(page: ResolvedPage, options: RenderOptions): Promise<RenderResult> {
  const { visitor, url, extra } = options
  // Única porta para a requisição: qualquer outra página pode ir para o cache, e roda sem ela.
  if (page.route?.cache !== false || !visitor) return outsideAction(() => onPage(page, () => render(page, options)))
  return visitor(() => {
    const login = pageRequest().cookies.get(LOGIN_COOKIE) ?? ''
    return onPage(page, () => render(page, { ...options, extra: { ...extra, login } }))
  }, url)
}

/**
 * Só as partes pessoais da página de `request` (./personal.tsx), enxergando quem pediu. Quem diz quais são é a
 * cópia guardada da página (core/plugins/built-in/rsc/serve.ts). `embed`: em scripts, para o fim do HTML.
 *
 * Vai junto a marca do login de quem pediu: o navegador não mostra a parte se quem está nele já é outra pessoa.
 * Cada parte é uma entrada do payload: a que falha, ou faz redirect() ou notFound(), não leva as outras junto.
 * Num escopo próprio: nada do que elas leem ou lançam conta para a página, que pode estar indo para o cache.
 */
export function renderParts(request: Request, parts: PagePart[], embed: boolean): ReadableStream<Uint8Array> {
  const page = resolvePage(new URL(request.url).pathname.replace(/\.rsc$/, '') || '/')
  const name = `${page.route?.path ?? page.pathname} (parte pessoal)`
  const onError = (error: unknown): string => errorDigest(error) ?? logError(error, name)
  const flight = runInScope(newScope(), () =>
    pageVisitor(request)(() =>
      onPage(page, () => {
        const payload: PageParts = {
          login: pageRequest().cookies.get(LOGIN_COOKIE) ?? '',
          parts: Object.fromEntries(parts.map((part) => [part.id, partElement(part)])),
        }
        return renderToReadableStream(payload, { onError })
      }),
    ),
  )
  if (!embed) return flight
  const encoder = new TextEncoder()
  return flight.pipeThrough(
    new TransformStream<Uint8Array, Uint8Array>({
      transform: (chunk, controller) => controller.enqueue(encoder.encode(rowScript(chunk, '__rscParts'))),
    }),
  )
}

async function render(page: ResolvedPage, options: RenderOptions): Promise<RenderResult> {
  const deepest = segmentChain(page).length - 1
  const failure = page.route ? options.failure : notFoundError()
  let outcome: Outcome = failure === undefined ? { status: 200 } : outcomeFor(page, failure, deepest)

  for (;;) {
    try {
      return { status: outcome.status, body: await attempt(page, outcome, options) }
    } catch (error) {
      const target = parseRedirect(error)
      if (target) return { redirect: target.url, status: target.status }
      // Falhou de novo: a tela usada também quebrou, ou o erro vem de um layout
      // acima dela. Sobe até uma que funcione; sem nenhuma, o erro é do chamador.
      const from =
        outcome.status === 200
          ? deepest
          : outcome.status === 404 && !isNotFound(error)
            ? outcome.level
            : outcome.level - 1
      outcome = outcomeFor(page, error, from)
    }
  }
}
