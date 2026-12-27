// Navegação RSC: funções usadas pelos componentes e o que client e servidor combinam.
//
// Por quê window e não um let de módulo: no RSC, o mesmo módulo pode ser
// carregado em ambientes/grafos diferentes (o RscLink vem do grafo do payload;
// o entry.browser é o grafo client). window é o único estado compartilhado
// garantido entre eles no browser. O roteador em si está em ./router.ts.
import { isPageRoute } from '@core/utils/page-route'
import type { ActionReply, ActionResult } from './router'

export const RSC_CONTENT_TYPE = 'text/x-component;charset=utf-8'
/** Resposta de uma navegação `.rsc` que deve ir para outro endereço: o fetch seguiria um 307 sozinho e receberia HTML. */
export const REDIRECT_HEADER = 'x-rsc-redirect'

export interface NavigateOptions {
  /** Troca a entrada atual do histórico em vez de criar outra. */
  replace?: boolean
  /** Continuação de um redirect() (conta para o limite que evita laços). */
  redirect?: boolean
}

export interface RscRouter {
  navigate(url: URL, options?: NavigateOptions): void
  refresh(): void
  prefetch(url: URL): void
  /** Executa uma Server Action. `send` recebe o endereço da página a atualizar. */
  act(send: (rscUrl: string) => Promise<ActionReply>): Promise<ActionResult>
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

/** O destino, se for uma página deste site; senão null (o navegador cuida). */
export function pageUrl(href: string): URL | null {
  if (!URL.canParse(href, window.location.href)) return null
  const url = new URL(href, window.location.href)
  return url.origin === window.location.origin && isPageRoute(url.pathname) ? url : null
}

/** Vai para um endereço sem recarregar; o que não é página daqui abre normalmente. */
export function navigate(href: string, options: NavigateOptions = {}): void {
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

/** Busca a página antes do clique. Ignora a atual e o que não é página deste site. */
export function prefetch(href: string): void {
  const url = pageUrl(href)
  if (!url || savesData()) return
  if (toRscUrl(url) !== toRscUrl(new URL(window.location.href))) window.__rscRouter?.prefetch(url)
}
