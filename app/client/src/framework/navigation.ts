// Navegação RSC: funções usadas pelos componentes e o que client e servidor combinam.
//
// Por quê window e não um let de módulo: no RSC, o mesmo módulo pode ser
// carregado em ambientes/grafos diferentes (o RscLink vem do grafo do payload;
// o entry.browser é o grafo client). window é o único estado compartilhado
// garantido entre eles no browser. O roteador em si está em ./router.ts.
import type { Href } from '@core/utils/href'
import { isPageRoute } from '@core/utils/page-route'
import { PARTS_SUFFIX } from '@core/utils/rsc-action'
import { loginMark } from '../lib/login-cookie'
import type { ActionResult, PageParts, SendAction } from './router'

export const RSC_CONTENT_TYPE = 'text/x-component;charset=utf-8'

export interface NavigateOptions {
  /** Troca a entrada atual do histórico em vez de criar outra. */
  replace?: boolean
  /** `false`: a página nova aparece na altura em que a pessoa está, em vez de no topo. */
  scroll?: boolean
  /** Continuação de um redirect() (conta para o limite que evita laços). */
  redirect?: boolean
  /** O link clicado: só ele mostra que está abrindo (useLinkStatus). */
  link?: Element | undefined
}

/** A página que está sendo aberta. */
export interface Opening {
  /** Como foi pedida, mesmo que um redirect() leve a outra: `/busca?q=pão`. */
  href: string
  link?: Element | undefined
}

export interface RscRouter {
  navigate(url: URL, options?: NavigateOptions): void
  refresh(): void
  prefetch(url: URL): void
  /** Um link para `url` entrou na tela, ou saiu dela. */
  nearby(url: URL, visible: boolean): void
  /** Os dados mudaram: as páginas buscadas antes não valem mais. */
  forget(): void
  /** Avisa quando uma navegação começa ou termina. */
  subscribe(notify: () => void): () => void
  opening(): Opening | null
  /** Muda quando as partes pessoais (./personal.tsx) precisam ser pedidas de novo: outra página, ação, login. */
  view(): number
  /** As partes pessoais da página na tela: as que vieram no HTML ou, depois, as que o servidor montar. */
  parts(): Promise<PageParts>
  /** A página na tela pede uma parte que o servidor não mandou: é de uma cópia que ele já trocou. */
  missingPart(): void
  /** Algo de quem está na tela pode ter mudado (uma gravação pelo `api`): pede as partes de novo. */
  renewParts(): void
  /** Alguém entrou ou saiu, nesta aba ou em outra: o que era de quem estava antes sai da tela. */
  loginChanged(): void
  /** Executa uma Server Action. `send` recebe o endereço da página a atualizar. */
  act(send: SendAction): Promise<ActionResult>
}

declare global {
  interface Window {
    __rscRouter?: RscRouter
  }
}

/** Carregamento normal do navegador (num objeto para os testes poderem observar). */
export const browserLoad = {
  assign: (href: string) => window.location.assign(href),
  replace: (href: string) => window.location.replace(href),
  reload: () => window.location.reload(),
}

/** Endereço do payload de uma página: `/blog?p=2#fim` → `/blog.rsc?p=2`. */
export function toRscUrl({ pathname, search }: URL): string {
  return `${pathname.replace(/(.)\/$/, '$1')}.rsc${search}`
}

/** Endereço das partes pessoais de uma página: `/loja?cor=azul` → `/loja.parts.rsc?cor=azul`. */
export function toPartsUrl({ pathname, search }: URL): string {
  return `${pathname.replace(/(.)\/$/, '$1')}${PARTS_SUFFIX}${search}`
}

/** O destino, se for uma página deste site; senão null (o navegador cuida). */
export function pageUrl(href: string): URL | null {
  if (!URL.canParse(href, window.location.href)) return null
  const url = new URL(href, window.location.href)
  return url.origin === window.location.origin && isPageRoute(url.pathname) ? url : null
}

/** Vai para um endereço sem recarregar; o que não é página daqui abre normalmente. */
export function navigate(href: Href, options: NavigateOptions = {}): void {
  const url = pageUrl(href)
  if (url && window.__rscRouter) window.__rscRouter.navigate(url, options)
  else if (options.replace) browserLoad.replace(href)
  else browserLoad.assign(href)
}

/** Busca a página atual de novo no servidor, sem perder o estado dos client components. */
export function refresh(): void {
  if (window.__rscRouter) window.__rscRouter.refresh()
  else browserLoad.reload()
}

/** O usuário pediu economia de dados, ou a conexão é lenta demais para gastar à toa. */
function savesData(): boolean {
  const { connection } = navigator as Navigator & { connection?: { saveData?: boolean; effectiveType?: string } }
  return Boolean(connection?.saveData || connection?.effectiveType?.includes('2g'))
}

/** A página do link, se vale buscá-la antes: outra página deste site, sem economia de dados. */
function worthFetching(href: string): URL | null {
  const url = pageUrl(href)
  return url && !savesData() && toRscUrl(url) !== toRscUrl(new URL(window.location.href)) ? url : null
}

/** Busca a página antes do clique. */
export function prefetch(href: Href): void {
  const url = worthFetching(href)
  if (url) window.__rscRouter?.prefetch(url)
}

/** O link entrou na tela ou saiu. O servidor não guarda página com query nem de quem entrou: nem pergunta. */
export function nearby(href: string, visible: boolean): void {
  const url = worthFetching(href)
  if (url && !url.search && !loginMark()) window.__rscRouter?.nearby(url, visible)
}
