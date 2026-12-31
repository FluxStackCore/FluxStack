'use client'
// Link client-side para navegação RSC sem reload. Intercepta o clique e usa o
// roteador. Cai pra <a> normal em ctrl/cmd-click, `external`, outros sites e
// endereços que não são páginas (/api, /swagger, arquivos).
import { useEffect, useRef, type AriaAttributes, type ReactNode, type MouseEvent } from 'react'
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
  className,
  children,
  external,
  prefetch = true,
  ...aria
}: AriaAttributes & {
  href: string
  className?: string
  children: ReactNode
  external?: boolean
  /**
   * Buscar a página antes do clique: ao aparecer na tela, se o servidor já a tem pronta, ou ao pousar o
   * mouse, focar ou tocar. Desligue se só abri-la já tem efeito ou é cara.
   */
  prefetch?: boolean
}) {
  const hover = useRef<ReturnType<typeof setTimeout>>(undefined)
  const link = useRef<HTMLAnchorElement>(null)
  useEffect(() => () => clearTimeout(hover.current), [])
  useEffect(() => {
    // Em dev o servidor não guarda páginas.
    if (import.meta.env.PROD && prefetch && !external && link.current) return watchLink(link.current, href)
    return undefined
  }, [prefetch, external, href])

  const early = () => {
    if (prefetch && !external) fetchAhead(href)
  }

  function onClick(e: MouseEvent<HTMLAnchorElement>) {
    if (external) return // deixa o browser tratar (ex: /swagger, target _blank)
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return
    const url = pageUrl(href)
    if (!url || isSamePageHash(url)) return
    e.preventDefault()
    navigate(href)
  }

  return (
    <a
      {...aria}
      ref={link}
      href={href}
      className={className}
      onClick={onClick}
      onMouseEnter={() => {
        hover.current = setTimeout(early, HOVER_MS)
      }}
      onMouseLeave={() => clearTimeout(hover.current)}
      onFocus={early}
      onTouchStart={early}
      {...(external ? { target: '_blank', rel: 'noopener noreferrer' } : {})}
    >
      {children}
    </a>
  )
}
