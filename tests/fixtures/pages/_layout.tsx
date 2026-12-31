import { UserMenu } from '@client/src/components/UserMenu'
import { RscLink } from '@client/src/framework/RscLink'
import type { LayoutProps, Metadata, PageDocument } from '@client/src/framework/routes'
import { Menu } from './_menu'
import { Counter } from './_widgets'

const LINKS = [
  '/',
  '/lento',
  '/longa',
  '/longa#fim',
  '/artigos/a',
  '/artigos/b',
  '/artigos/sumiu',
  '/artigos/mudou',
  '/artigos/erro',
  '/tardio/sumiu',
  '/tardio/mudou',
  '/tardio/erro',
  '/tardio/ok',
  '/quebrado',
  '/laco/a',
  '/ao-vivo/ok',
  '/ao-vivo/sumiu',
  '/ao-vivo/erro',
  '/nao-existe',
  '/acoes/destino',
  '/scripts',
  '/longa?p=2',
]

export const document: PageDocument = {
  html: { className: 'tema', 'data-tema': 'escuro' },
  body: { className: 'corpo' },
}

export const metadata: Metadata = { openGraph: { siteName: 'Testes' }, themeColor: '#123456' }

export default function RootLayout({ children }: LayoutProps) {
  return (
    <div data-layout="raiz">
      <Counter name="raiz" />
      <ul>
        {LINKS.map((href) => (
          <li key={href}>
            <RscLink href={href}>ir {href}</RscLink>
          </li>
        ))}
      </ul>
      <Menu />
      {/* Quem mostra o nome é o navegador: tests/integration/rsc/back-button.test.ts. */}
      <UserMenu href="/entrar" />
      <main>{children}</main>
    </div>
  )
}
