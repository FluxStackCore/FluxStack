// FluxStack: app/client/src/pages/produtos/_layout.tsx
import { RscLink } from '@client/src/framework/RscLink'
import type { LayoutProps } from '@client/src/framework/routes'

export default function ProdutosLayout({ children }: LayoutProps) {
  return (
    <section>
      <RscLink href="/produtos">Produtos</RscLink>
      {children}
    </section>
  )
}
