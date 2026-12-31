'use client'
// Link client-side para navegação RSC sem reload. Intercepta o clique e usa o
// roteador. Cai pra <a> normal em ctrl/cmd-click, `external`, outros sites e
// endereços que não são páginas (/api, /swagger, arquivos). O link da página atual sai com `aria-current="page"`.
import { useEffect, useRef, type ComponentProps, type MouseEvent, type ReactNode } from 'react'
import type { Href } from '@core/utils/href'
import { canonicalPath } from '@core/utils/page-route'
import { LinkContext, usePathname } from './address'
import { navigate, pageUrl, prefetch as fetchAhead } from './navigation'
import { watchLink } from './visible-links'

/** Tempo do mouse parado no link antes de buscar: só passar por cima não conta. */
const HOVER_MS = 50

/** Só o hash muda: o navegador já rola sozinho até o elemento. */
function isSamePageHash(url: URL): boolean {
  const here = window.location
  return url.hash !== '' && url.pathname === here.pathname && url.search === here.search
}

export function RscLink({
  href,
  children,
  external,
  prefetch = true,
  replace = false,
  scroll = true,
  onClick,
  onMouseEnter,
  onMouseLeave,
  onFocus,
  onTouchStart,
  ...rest
}: Omit<ComponentProps<'a'>, 'ref' | 'href'> & {
  /** Conferido pelo TypeScript (ver core/utils/href.ts). Endereço que só se conhece ao rodar: `endereco as Href`. */
  href: Href
  children: ReactNode
  external?: boolean
  /**
   * Buscar a página antes do clique: ao aparecer na tela, se o servidor já a tem pronta, ou ao pousar o
   * mouse, focar ou tocar. Desligue se só abri-la já tem efeito ou é cara.
   */
  prefetch?: boolean
  /** Troca a entrada do histórico: "voltar" não passa por esta página. */
  replace?: boolean
  /** `false`: a página nova aparece na altura em que a pessoa está. */
  scroll?: boolean
}) {
  const hover = useRef<ReturnType<typeof setTimeout>>(undefined)
  const link = useRef<HTMLAnchorElement>(null)
  const pathname = usePathname()
  useEffect(() => () => clearTimeout(hover.current), [])
  useEffect(() => {
    // Em dev o servidor não guarda páginas.
    if (import.meta.env.PROD && prefetch && !external && link.current) return watchLink(link.current, href)
    return undefined
  }, [prefetch, external, href])

  const early = () => {
    if (prefetch && !external) fetchAhead(href)
  }

  /** `/swagger` em outra aba, arquivo para baixar: o navegador trata. */
  const ours = !external && rest.download === undefined && (rest.target ?? '_self') === '_self'

  function open(e: MouseEvent<HTMLAnchorElement>) {
    onClick?.(e)
    if (!ours || e.defaultPrevented) return
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return
    const url = pageUrl(href)
    if (!url || isSamePageHash(url)) return
    e.preventDefault()
    navigate(href, { replace, scroll, link: e.currentTarget })
  }

  return (
    <a
      aria-current={canonicalPath(href) === pathname ? 'page' : undefined}
      {...rest}
      ref={link}
      href={href}
      onClick={open}
      onMouseEnter={(e) => {
        onMouseEnter?.(e)
        hover.current = setTimeout(early, HOVER_MS)
      }}
      onMouseLeave={(e) => {
        onMouseLeave?.(e)
        clearTimeout(hover.current)
      }}
      onFocus={(e) => {
        onFocus?.(e)
        early()
      }}
      onTouchStart={(e) => {
        onTouchStart?.(e)
        early()
      }}
      {...(external ? { target: '_blank', rel: 'noopener noreferrer' } : {})}
    >
      <LinkContext.Provider value={link}>{children}</LinkContext.Provider>
    </a>
  )
}
