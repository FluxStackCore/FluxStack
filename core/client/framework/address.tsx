'use client'
// Onde a pessoa está e para onde vai: usePathname(), useParams(), useSearchParams(), useNavigating() e useLinkStatus().
//
// O caminho vem junto com a página (RscRoot): muda no mesmo instante que ela e sai certo no HTML. A busca (`?q=`) não
// vai no HTML, que é igual para todos: ao abrir o site ela é vazia, e logo depois a do endereço.
import { createContext, useContext, useMemo, useSyncExternalStore, type ReactNode, type RefObject } from 'react'
import { ParamsContext } from './params-context'
import type { RouteParams } from './routes'

export { useParams } from './params-context'

const PathContext = createContext('')
const LangContext = createContext<string | undefined>(undefined)
/** A busca da página na tela, depois da primeira navegação (entry.browser). */
export const SearchContext = createContext<string | undefined>(undefined)
/** O link em volta, para useLinkStatus(). */
export const LinkContext = createContext<RefObject<Element | null> | null>(null)

export function AddressProvider({
  pathname,
  params,
  lang,
  children,
}: {
  pathname: string
  params: RouteParams
  lang?: string | undefined
  children: ReactNode
}) {
  return (
    <PathContext.Provider value={pathname}>
      <ParamsContext.Provider value={params}>
        <LangContext.Provider value={lang}>{children}</LangContext.Provider>
      </ParamsContext.Provider>
    </PathContext.Provider>
  )
}

/** O idioma da página, também num site de um só: para as telas que vêm com o framework. */
export const usePageLang = (): string | undefined => useContext(LangContext)

const nothing = () => {}
const subscribe = (notify: () => void) => window.__rscRouter?.subscribe(notify) ?? nothing

/** O caminho da página na tela, como na barra de endereços: `/en/sobre`. */
export const usePathname = (): string => useContext(PathContext)

/** A busca do endereço: `useSearchParams().get('q')`. */
export function useSearchParams(): URLSearchParams {
  const shown = useContext(SearchContext)
  const search = useSyncExternalStore(
    subscribe,
    () => shown ?? window.location.search,
    () => '',
  )
  return useMemo(() => new URLSearchParams(search), [search])
}

/** O endereço que está sendo aberto (`/busca?q=x`), ou null: para uma barra de progresso. */
export const useNavigating = (): string | null =>
  useSyncExternalStore(
    subscribe,
    () => window.__rscRouter?.opening()?.href ?? null,
    () => null,
  )

/** Dentro de um <RscLink>: a página dele está sendo aberta? */
export function useLinkStatus(): { pending: boolean } {
  const link = useContext(LinkContext)
  const pending = useSyncExternalStore(
    subscribe,
    () => Boolean(link?.current) && window.__rscRouter?.opening()?.link === link?.current,
    () => false,
  )
  return { pending }
}
