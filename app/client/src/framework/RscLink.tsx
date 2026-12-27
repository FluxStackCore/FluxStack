'use client'
// Link client-side para navegação RSC sem reload. Intercepta o clique e usa o
// roteador. Cai pra <a> normal em ctrl/cmd-click, `external`, outros sites e
// endereços que não são páginas (/api, /swagger, arquivos).
import type { ReactNode, MouseEvent } from 'react'
import { navigate, pageUrl } from './navigation'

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
}: {
  href: string
  className?: string
  children: ReactNode
  external?: boolean
}) {
  function onClick(e: MouseEvent<HTMLAnchorElement>) {
    if (external) return // deixa o browser tratar (ex: /swagger, target _blank)
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return
    const url = pageUrl(href)
    if (!url || isSamePageHash(url)) return
    e.preventDefault()
    navigate(href)
  }

  return (
    <a href={href} className={className} onClick={onClick} {...(external ? { target: '_blank', rel: 'noopener noreferrer' } : {})}>
      {children}
    </a>
  )
}
