// ENTRY BROWSER do FluxStack — controlador client puro do RSC.
// Roda UMA vez no load. Responsável por:
//  1. Hidratar o documento com o payload que veio no HTML.
//  2. Ligar o roteador (./router.ts): busca o .rsc da rota e re-renderiza só o
//     conteúdo, mantendo o processo client vivo.
//  3. Manter um keep-alive da conexão WebSocket fora da árvore RSC, num root
//     próprio que nunca é tocado pela navegação → 1 conexão para a sessão toda.
import { createFromFetch, createFromReadableStream, setServerCallback } from '@vitejs/plugin-rsc/browser'
import { hydrateRoot, createRoot } from 'react-dom/client'
import { StrictMode, startTransition, useLayoutEffect, useState } from 'react'
import { LiveComponentsProvider } from '@/core/client'
import { REDIRECT_HEADER } from '@core/utils/rsc-action'
import { callAction, offerReload, pageCacheMode } from './call-action'
import { LIVE_TRANSPORT } from './liveTransport'
import { readEmbeddedPayload, type RscPayload } from './payload'
import { createRouter, type Loaded } from './router'
import { isOutdated, mayReload } from './version'

interface View {
  payload: RscPayload
  onCommit?: () => void
}

let setView: ((view: View) => void) | undefined
/** Navegação concluída antes de a hidratação terminar. */
let waiting: View | undefined
let navigated = false

/** Leitor de tela: diz o título da página nova, como faria num carregamento comum. */
const announcer = document.createElement('div')
announcer.setAttribute('aria-live', 'polite')
announcer.className = 'sr-only'
let announced = window.location.pathname

function announcePage(): void {
  if (window.location.pathname === announced) return
  announced = window.location.pathname
  announcer.textContent = document.title
}

function showView(view: View, now = false): void {
  navigated = true
  if (!setView) waiting = view
  else if (now) setView(view)
  else startTransition(() => setView?.(view))
}

/** Raiz do documento: mostra o payload atual e avisa quando ele chega à tela. */
function Screen({ initial }: { initial: RscPayload }) {
  const [view, set] = useState<View>({ payload: initial })
  useLayoutEffect(() => {
    setView = set
    if (waiting) showView(waiting)
  }, [])
  useLayoutEffect(() => {
    view.onCommit?.()
    announcePage()
  }, [view])
  return view.payload.root
}

/** Busca uma página no servidor. Rejeita se a resposta não for uma. */
async function load(rscUrl: string, signal?: AbortSignal): Promise<Loaded> {
  return readPage(rscUrl, await fetch(rscUrl, { signal, cache: pageCacheMode() }))
}

async function loadAhead(rscUrl: string): Promise<Loaded> {
  const response = await fetch(rscUrl, { priority: 'low', cache: pageCacheMode() })
  // De outro build, vira carregamento normal no clique.
  if (response.status >= 500 || isOutdated(response)) throw new Error(`${rscUrl}: ${response.status}`)
  return readPage(rscUrl, response)
}

async function readPage(rscUrl: string, response: Response): Promise<Loaded> {
  const redirect = response.headers.get(REDIRECT_HEADER)
  if (redirect) return { redirect }
  // 404 e 500 também trazem a página pronta; HTML ou JSON aqui é sinal de problema.
  if (!response.headers.get('content-type')?.startsWith('text/x-component')) {
    throw new Error(`Resposta inesperada de ${rscUrl}: ${response.status}`)
  }
  if (isOutdated(response) && mayReload(rscUrl, response)) throw new Error('O site foi atualizado')
  return { payload: await createFromFetch<RscPayload>(Promise.resolve(response)) }
}

async function main() {
  const initial = await createFromReadableStream<RscPayload>(readEmbeddedPayload())

  // Antes de hidratar: um redirect() tardio já pode precisar dele.
  window.__rscRouter = createRouter({
    load,
    loadAhead,
    initial,
    onOutdated: () => void offerReload('O site foi atualizado. Recarregue para ver a página nova.'),
    show: (payload, onCommit, now) => showView({ payload, onCommit }, now),
  })

  setServerCallback(callAction)

  hydrateRoot(document, <Screen initial={initial} />, {
    formState: initial.formState ?? null,
    // Sem barreira que o trate, o React apaga o documento: melhor recarregar do que
    // tela vazia. Só depois de navegar, para não entrar em laço no carregamento.
    onUncaughtError(error) {
      console.error(error)
      if (navigated) window.location.reload()
    },
  })

  // Keep-alive da conexão WS — root separado, nunca tocado pela navegação.
  const keepAliveEl = document.createElement('div')
  keepAliveEl.style.display = 'none'
  keepAliveEl.setAttribute('data-ws-keepalive', '')
  document.body.append(keepAliveEl, announcer)
  createRoot(keepAliveEl).render(
    <StrictMode>
      <LiveComponentsProvider transport={LIVE_TRANSPORT} autoConnect reconnectInterval={1000} heartbeatInterval={30000}>
        {null}
      </LiveComponentsProvider>
    </StrictMode>,
  )
}

main()

// Dev: um server component mudou, ou uma página foi criada ou apagada.
import.meta.hot?.on('rsc:update', () => window.__rscRouter?.refresh())
