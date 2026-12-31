'use client'
import type { MouseEvent, ReactNode } from 'react'
import type { Href } from '@core/utils/href'
import { LANGUAGE_COOKIE } from '@core/utils/rsc-action'
import { navigate } from './navigation'

/** A mesma página em outro idioma, com a busca e o hash do endereço. */
export function LanguageLink({
  lang,
  href,
  current,
  className,
  children,
}: {
  lang: string
  href: string
  current: boolean
  className?: string | undefined
  children: ReactNode
}) {
  function onClick(event: MouseEvent) {
    // biome-ignore lint/suspicious/noDocumentCookie: o cookieStore não existe em todos os navegadores
    document.cookie = `${LANGUAGE_COOKIE}=${lang}; Path=/; Max-Age=31536000; SameSite=Lax`
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return
    event.preventDefault()
    navigate((href + window.location.search + window.location.hash) as Href)
  }
  return (
    <a
      href={href}
      hrefLang={lang}
      lang={lang}
      aria-current={current || undefined}
      className={className}
      onClick={onClick}
    >
      {children}
    </a>
  )
}
