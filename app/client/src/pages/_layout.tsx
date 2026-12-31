// Moldura de todas as páginas, também das telas de erro e "não encontrada". Continua montada ao navegar.
import { SiteHeader } from '../components/SiteHeader'
import type { LayoutProps, PageDocument } from '../framework/routes'

/** Atributos do <html> e do <body>: `{ html: { className: 'dark' } }`. */
export const document: PageDocument = {}

export default function RootLayout({ children }: LayoutProps) {
  return (
    <>
      <a
        href="#conteudo"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[60] focus:rounded-lg focus:bg-white focus:px-4 focus:py-2 focus:text-sm focus:font-semibold focus:text-black"
      >
        Pular para o conteúdo
      </a>
      <SiteHeader />
      <main id="conteudo" tabIndex={-1} className="outline-none">
        {children}
      </main>
    </>
  )
}
