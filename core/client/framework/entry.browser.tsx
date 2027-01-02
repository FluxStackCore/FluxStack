// ENTRY BROWSER do FluxStack — controlador client puro do RSC.
// Roda UMA vez no load. Responsável por:
//  1. Hidratar o documento com o payload que veio no HTML.
//  2. Ligar o roteador (./router.ts): busca o .rsc da rota e re-renderiza só o
//     conteúdo, mantendo o processo client vivo.
// A conexão Live não passa por aqui: só as páginas que a usam a carregam (./LiveConnection.tsx).
import '../csrf-fetch' // primeiro: ver o arquivo
import { createFromFetch, createFromReadableStream, setServerCallback } from '@vitejs/plugin-rsc/browser'
import { hydrateRoot } from 'react-dom/client'
import { startTransition, useLayoutEffect, useState } from 'react'
import { NEARBY_HEADER, PARTS_HEADER, REDIRECT_HEADER } from '../../utils/rsc-action'
import { API_WRITE_EVENT } from '../../utils/api-write-event'
import { SearchContext } from './address'
import { callAction, dataChanged, offerReload, pageCacheMode } from './call-action'
import type { OpenPage } from './nearby'
import { readEmbeddedParts, readEmbeddedPayload, type RscPayload } from './payload'
import { showNotice } from './notice'
import { createRouter, NoAnswer, type Loaded, type PageParts } from './router'
import { pageTexts } from './texts'
import { isOutdated, mayReload, reloadWhenOutdated } from './version'
import { onLoginChange } from '../login-cookie'

interface View {
  payload: RscPayload
  /** Ausente na página que veio no HTML, que é igual para todos. */
  search?: string
  onCommit?: () => void
}

let setView: ((view: View) => void) | undefined
/** Navegação concluída antes de a hidratação terminar. */
let waiting: View | undefined
let navigated = false

/** Leitor de tela: diz o título da página nova, como faria num carregamento comum. */
const announcer = document.createElement('div')
announcer.setAttribute('aria-live', 'polite')
announcer.style.cssText =
  'position:absolute;width:1px;height:1px;margin:-1px;padding:0;overflow:hidden;clip-path:inset(50%);white-space:nowrap;border:0'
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
  return <SearchContext.Provider value={view.search}>{view.payload.root}</SearchContext.Provider>
}

/** Busca uma página no servidor. Rejeita se a resposta não for uma. */
async function load(rscUrl: string, signal?: AbortSignal): Promise<Loaded> {
  const response = await fetch(rscUrl, { signal: signal ?? null, cache: pageCacheMode() }).catch((cause: unknown) => {
    throw new NoAnswer('Sem resposta do servidor', { cause })
  })
  return readPage(rscUrl, response)
}

async function loadAhead(rscUrl: string): Promise<Loaded> {
  const response = await fetch(rscUrl, { priority: 'low', cache: pageCacheMode() })
  // De outro build, vira carregamento normal no clique.
  if (response.status >= 500 || isOutdated(response)) throw new Error(`${rscUrl}: ${response.status}`)
  return readPage(rscUrl, response)
}

async function loadCopy(rscUrl: string): Promise<OpenPage | null> {
  const headers = { [NEARBY_HEADER]: '1' }
  const response = await fetch(rscUrl, { headers, priority: 'low', cache: pageCacheMode() })
  if (response.status !== 200 || isOutdated(response)) return null
  const body = await response.blob()
  return () => readPage(rscUrl, new Response(body, response))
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

/** As partes pessoais: as que vieram no fim do HTML ou, se ele não trouxe nenhuma, as que o servidor montar agora. */
async function loadParts(partsUrl: string, embedded: boolean): Promise<PageParts> {
  const sent = embedded ? await readEmbeddedParts() : null
  if (sent) return createFromReadableStream<PageParts>(sent)
  const response = await fetch(partsUrl, { headers: { [PARTS_HEADER]: '1' }, cache: 'no-store' })
  if (!response.ok || !response.headers.get('content-type')?.startsWith('text/x-component')) {
    throw new Error(`Resposta inesperada de ${partsUrl}: ${response.status}`)
  }
  return createFromFetch<PageParts>(Promise.resolve(response))
}

async function main() {
  reloadWhenOutdated()
  const initial = await createFromReadableStream<RscPayload>(readEmbeddedPayload())

  // Antes de hidratar: um redirect() tardio já pode precisar dele.
  window.__rscRouter = createRouter({
    load,
    loadAhead,
    loadCopy,
    loadParts,
    initial,
    onForget: dataChanged,
    onOutdated: () => void offerReload(pageTexts().updated),
    onNoAnswer: async () => {
      const again = await showNotice(pageTexts().offline, pageTexts().retry)
      if (again) window.__rscRouter?.refresh()
    },
    show: (payload, search, onCommit, now) => showView({ payload, search, onCommit }, now),
  })

  setServerCallback(callAction)
  onLoginChange(() => window.__rscRouter?.loginChanged())
  window.addEventListener(API_WRITE_EVENT, () => {
    window.__rscRouter?.forget()
    window.__rscRouter?.renewParts() // o carrinho, o nome: o que a gravação mudou pode estar numa parte pessoal
  })

  hydrateRoot(document, <Screen initial={initial} />, {
    formState: initial.formState ?? null,
    // Sem barreira que o trate, o React apaga o documento: melhor recarregar do que
    // tela vazia. Só depois de navegar, para não entrar em laço no carregamento.
    onUncaughtError(error) {
      console.error(error)
      if (navigated) window.location.reload()
    },
  })

  document.body.append(announcer)
}

main()

// Dev: um server component mudou, ou uma página foi criada ou apagada.
import.meta.hot?.on('rsc:update', () => window.__rscRouter?.refresh())
const hot = import.meta.hot
if (hot) {
  void import('./dev-typed').then(({ keepTypedOnRestart }) => keepTypedOnRestart(hot))
}
