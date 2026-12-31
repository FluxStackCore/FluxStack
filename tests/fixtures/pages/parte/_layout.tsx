import { RscLink } from '@client/src/framework/RscLink'
import type { LayoutProps } from '@client/src/framework/routes'
import { Who } from './_partes'

/** A parte da moldura continua na tela de uma página para a outra. */
export default function PartLayout({ children }: LayoutProps) {
  return (
    <section>
      <Who
        place="moldura"
        fallback={
          <a href="/entrar" data-testid="espera-moldura">
            Entrar
          </a>
        }
      />
      <RscLink href="/parte">parte: início</RscLink>
      <RscLink href="/parte/outra?q=azul">parte: outra</RscLink>
      {children}
    </section>
  )
}
