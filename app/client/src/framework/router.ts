// Roteador do navegador: decide QUAL página mostrar, cuida do histórico e da
// rolagem. Buscar (`load`) e desenhar (`show`) vêm do entry.browser.
import { browserLoad, pageUrl, toPartsUrl, toRscUrl, type Opening, type RscRouter } from './navigation'
import type { PageParts, RscPayload } from './payload'
import { NearbyPages, type OpenPage } from './nearby'
import { PrefetchCache } from './prefetch'
import { createScrollMemory } from './scroll'
import { loginMark } from '../lib/login-cookie'

/** O que o servidor respondeu a uma navegação. */
export type Loaded = { payload: RscPayload } | { redirect: string }

/** O pedido nem teve resposta: sem rede, ou servidor fora do ar. */
export class NoAnswer extends Error {}

/** O que o servidor respondeu a uma Server Action. */
export type ActionReply = Loaded & {
  /** A ação fez redirect() e a página recebida é a de destino. */
  location?: string | undefined
  /** O que a ação devolveu; ausente se ela terminou em redirect() ou notFound(). */
  value?: Promise<unknown> | undefined
  /** A página é de um build mais novo que o JavaScript desta aba: não dá para montá-la aqui. */
  outdated?: boolean
}

/** `null` quando a ação não devolveu nada: redirect() ou notFound(). */
export type ActionResult = { value: unknown } | null

export type { PageParts }

export interface RouterDeps {
  /** As partes pessoais: as que vieram no HTML (`embedded`) ou as que o servidor montar agora para `partsUrl`. */
  loadParts?(partsUrl: string, embedded: boolean): Promise<PageParts>
  /** Busca uma página. Rejeita se a resposta não servir; o roteador recarrega. */
  load(rscUrl: string, signal?: AbortSignal): Promise<Loaded>
  /** O mesmo antes do clique; rejeita também se o servidor falhou, para não guardar o erro. */
  loadAhead(rscUrl: string): Promise<Loaded>
  /** Cópia ainda fechada, só se o servidor já a tiver pronta. */
  loadCopy(rscUrl: string): Promise<OpenPage | null>
  /**
   * Desenha a página e chama `onCommit` quando ela estiver na tela. `search`: a busca do endereço
   * dela, que a barra de endereços só mostra depois. `now`: sem esperar uma Server Action em
   * andamento, a que o React prenderia a troca.
   */
  show(payload: RscPayload, search: string, onCommit: () => void, now?: boolean): void
  /** Os dados mudaram: o que o navegador guardou das páginas pode estar velho. */
  onForget(): void
  /** A ação devolveu algo para a tela atual, mas a página nova só abre recarregando. */
  onOutdated(): void
  /** `refresh()` ficou sem resposta; a tela continua como estava. */
  onNoAnswer(): void
  /** Página que veio no HTML. */
  initial: RscPayload
}

/** Envia a ação. `signal`: a pessoa saiu da página. `null`: saiu sem que o envio fosse feito. */
export type SendAction = (rscUrl: string, signal: AbortSignal) => Promise<ActionReply | null>

type Mode = 'push' | 'replace' | 'pop' | 'refresh'

/** O que acompanha a navegação até o fim, também num redirect(). */
interface Asked {
  opening: Opening
  scroll: boolean
}

interface Navigation {
  url: URL
  mode: Mode
  asked: Asked
  abort: AbortController
  loaded: boolean
}

/** Como os navegadores: passou disso é laço. */
const MAX_REDIRECTS = 20

/** A página foi montada para um login que não é mais o deste navegador. */
const isForSomeoneElse = ({ login }: RscPayload) => login !== undefined && login !== loginMark()

const pathOf = (url: URL | Location) => url.pathname + url.search

const askFor = (url: URL, link?: Element, scroll = true): Asked => ({
  opening: { href: pathOf(url) + url.hash, link },
  scroll,
})

function readKey(): string | undefined {
  const state: unknown = window.history.state
  if (typeof state !== 'object' || state === null || !('rscKey' in state)) return undefined
  return typeof state.rscKey === 'string' ? state.rscKey : undefined
}

export function createRouter({
  load,
  loadAhead,
  loadCopy,
  show,
  onForget,
  onOutdated,
  onNoAnswer,
  loadParts,
  initial,
}: RouterDeps): RscRouter {
  const scroll = createScrollMemory()
  const ahead = new PrefetchCache(loadAhead)
  const near = new NearbyPages(loadCopy)
  const forget = () => {
    ahead.clear()
    near.clear()
    onForget()
  }
  /** Só a navegação mais recente mexe na tela e no histórico. */
  let current: Navigation | null = null
  const listeners = new Set<() => void>()
  const setCurrent = (navigation: Navigation | null) => {
    current = navigation
    for (const notify of listeners) notify()
  }
  let shown = { payload: initial, url: new URL(window.location.href) }
  /** 0 enquanto a tela é a do HTML, que já trouxe as partes pessoais. */
  let view = 0
  let parts: Promise<PageParts> | null = null
  /** Uma vez por página: se a cópia nova também não tiver a parte, fica o `fallback`. */
  let healed = false
  /** As partes chegaram montadas para um login que não é o deste navegador, e já foram pedidas de novo. */
  let askedAgain = false
  const renewParts = () => {
    view++
    parts = null
    for (const notify of listeners) notify()
  }
  let redirects = 0
  /** Cancelado quando o usuário (ou um redirect) muda de página. */
  let visit = new AbortController()
  /** Server Actions rodam uma de cada vez, na ordem em que foram chamadas. */
  let queue: Promise<unknown> = Promise.resolve()
  let acting = 0

  /**
   * Pede as partes pessoais da tela. Entre o pedido (ou o HTML) e agora alguém pode ter entrado ou saído em outra
   * aba: se elas vieram para outro login, pede de novo, uma vez; o lugar de cada parte não as mostra (PersonalPart).
   */
  function askParts(): Promise<PageParts> {
    const asked = view
    const loading = loadParts?.(toPartsUrl(shown.url), view === 0) ?? Promise.resolve({ login: loginMark(), parts: {} })
    void loading.then(
      ({ login }) => {
        if (asked !== view) return
        if (login === loginMark()) askedAgain = false
        else if (!askedAgain) {
          askedAgain = true
          renewParts()
        }
      },
      () => {},
    )
    return loading
  }

  /** Identifica a entrada atual do histórico, para lembrar a rolagem dela. */
  function claimEntry(): string {
    const key = readKey() ?? crypto.randomUUID()
    window.history.replaceState({ ...window.history.state, rscKey: key }, '')
    return key
  }

  function cancelCurrent(): void {
    // Depois de carregada, a página pode ainda estar recebendo trechos: não corta.
    if (current && !current.loaded) current.abort.abort()
    setCurrent(null)
  }

  function hardLoad(url: URL, mode: Mode): void {
    setCurrent(null)
    if (mode === 'pop' || mode === 'refresh' || pathOf(url) === pathOf(window.location)) browserLoad.reload()
    else if (mode === 'replace') browserLoad.replace(url.href)
    else browserLoad.assign(url.href)
  }

  function commit({ url, mode, asked }: Navigation): void {
    const arrive = () => (asked.scroll ? scroll.toHash(url.hash) : scroll.stay())
    if (mode !== 'refresh') near.newView()
    if (mode === 'push') {
      const key = crypto.randomUUID()
      window.history.pushState({ rscKey: key }, '', url.href)
      scroll.enter(key)
      arrive()
    } else if (mode === 'replace') {
      window.history.replaceState(window.history.state, '', url.href)
      scroll.enter(claimEntry())
      arrive()
    } else if (mode === 'pop') {
      scroll.enter(claimEntry())
      scroll.restore(url.hash)
    }
  }

  /** Desenha uma página recebida; só vale se nada mais novo tomar o lugar dela. */
  function present(navigation: Navigation, payload: RscPayload, now: boolean): void {
    const { url, mode } = navigation
    navigation.loaded = true
    show(
      payload,
      url.search,
      () => {
        if (current !== navigation) return
        shown = { payload, url }
        commit(navigation)
        if (mode !== 'refresh') healed = false
        current = null
        renewParts()
        // Alguém entrou ou saiu enquanto ela vinha. Uma vez só, para não haver laço.
        if (mode !== 'refresh' && acting === 0 && isForSomeoneElse(payload)) refresh()
      },
      now,
    )
  }

  /** Assume o lugar de qualquer navegação em andamento. */
  function begin(url: URL, mode: Mode, asked = askFor(url)): Navigation {
    cancelCurrent()
    const navigation = { url, mode, asked, abort: new AbortController(), loaded: false }
    setCurrent(navigation)
    return navigation
  }

  async function go(url: URL, mode: Mode, asked = askFor(url)): Promise<void> {
    if (mode !== 'refresh') {
      visit.abort()
      visit = new AbortController()
    }
    const navigation = begin(url, mode, asked)

    const rscUrl = toRscUrl(url)
    let result: Loaded
    try {
      const early = ahead.take(rscUrl) ?? near.take(rscUrl)?.()
      const ready = early && (await early.catch(() => undefined))
      if (current !== navigation) return
      result = ready ?? (await load(rscUrl, navigation.abort.signal))
    } catch (error) {
      if (current !== navigation) return
      // Recarregar sem rede perderia o que a pessoa digitou. Se a tela é de quem já saiu, ela não pode ficar.
      if (mode === 'refresh' && error instanceof NoAnswer && !isForSomeoneElse(shown.payload)) {
        setCurrent(null)
        return onNoAnswer()
      }
      // O carregamento normal resolve ou mostra o erro.
      hardLoad(url, mode)
      return
    }
    if (current !== navigation) return
    navigation.loaded = true

    if ('redirect' in result) {
      const target = new URL(result.redirect, url)
      const next = mode === 'push' ? 'push' : 'replace'
      if (++redirects > MAX_REDIRECTS || !pageUrl(target.href)) return hardLoad(target, next)
      return go(target, next, asked)
    }

    present(navigation, result.payload, acting > 0)
  }

  function refresh(): void {
    forget() // buscadas antes do que motivou a atualização
    // Uma navegação em andamento já trará dados novos: recomeça ela.
    if (current) void go(current.url, current.mode, current.asked)
    else void go(new URL(window.location.href), 'refresh')
  }

  /** Executa uma Server Action e mostra a página que veio junto com o resultado. */
  async function act(send: SendAction): Promise<ActionResult> {
    // A página que está (ou vai entrar) na tela é a que o servidor devolve atualizada.
    const page = current?.url ?? new URL(window.location.href)
    const { signal } = visit
    let reply: ActionReply | null
    try {
      reply = await send(toRscUrl(page), signal)
    } finally {
      forget() // mesmo se falhou: a ação pode ter mudado algo antes
    }
    if (!reply) return null
    if (signal.aborted) {
      // O usuário já foi para outra página, talvez lida antes de a ação terminar.
      refresh()
    } else if ('redirect' in reply) {
      const target = new URL(reply.redirect, page)
      redirects = 0
      if (pageUrl(target.href)) void go(target, 'push')
      else hardLoad(target, 'push')
    } else if (reply.location !== undefined) {
      const target = new URL(reply.location, page)
      if (reply.outdated) hardLoad(target, 'push')
      else present(begin(target, target.href === window.location.href ? 'replace' : 'push'), reply.payload, false)
    } else if (reply.outdated) {
      const value = await reply.value
      if (value === undefined) hardLoad(page, 'refresh')
      else onOutdated()
    } else {
      present(begin(page, current?.mode ?? 'refresh', current?.asked), reply.payload, false)
    }
    return reply.value ? { value: await reply.value } : null
  }

  window.addEventListener('popstate', () => {
    redirects = 0
    const url = new URL(window.location.href)
    if (pathOf(url) !== pathOf(shown.url)) return void go(url, 'pop')

    // Mesma página, só mudou o hash (link `#x`, voltar, avançar): nada a buscar.
    // Uma navegação que já ia aparecer é desfeita.
    const wasShowing = current?.loaded
    cancelCurrent()
    if (wasShowing) show(shown.payload, shown.url.search, () => {})
    const known = readKey() !== undefined
    scroll.enter(claimEntry())
    if (known) scroll.restore(url.hash)
  })

  scroll.enter(claimEntry())
  scroll.resume()
  // Saiu entre o HTML e o JavaScript.
  if (isForSomeoneElse(initial)) refresh()

  return {
    loginChanged() {
      forget() // buscadas para quem estava antes
      renewParts()
      // Numa ação, a página que ela devolve já é a de quem entrou.
      if (acting === 0 && isForSomeoneElse(shown.payload)) refresh()
    },
    navigate(url, { replace, redirect, link, scroll } = {}) {
      redirects = redirect ? redirects + 1 : 0
      if (redirects > MAX_REDIRECTS) return console.error(`redirect() em laço; parado em ${url.href}`)
      const same = url.href === window.location.href
      void go(url, replace || same ? 'replace' : 'push', askFor(url, link, scroll))
    },
    prefetch(url) {
      const rscUrl = toRscUrl(url)
      ahead.add(rscUrl, near.take(rscUrl))
    },
    nearby(url, visible) {
      near.set(toRscUrl(url), visible)
    },
    refresh,
    forget,
    subscribe(notify) {
      listeners.add(notify)
      return () => listeners.delete(notify)
    },
    opening: () => (current && current.mode !== 'refresh' ? current.asked.opening : null),
    view: () => view,
    parts: () => (parts ??= askParts()),
    missingPart() {
      if (healed || current || acting > 0) return
      healed = true
      refresh()
    },
    renewParts,
    act(send) {
      acting++
      const result = queue
        .then(() => act(send))
        .finally(() => {
          acting--
        })
      queue = result.catch(() => {})
      return result
    },
  }
}
