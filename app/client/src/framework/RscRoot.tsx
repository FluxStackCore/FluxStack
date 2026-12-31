// O documento HTML e o encaixe das pastas de pages/ (ver ./routes.ts). Nada aqui é do projeto: cabeçalho,
// atributos do <html> e telas de erro ficam em pages/_layout.tsx, _error.tsx e _not-found.tsx.
import '../index.css' // Tailwind + temas
import { Fragment, Suspense, type ReactNode } from 'react'
import { appConfig } from '@config'
import { AddressProvider } from './address'
import { DefaultErrorPage, ErrorBoundary, NotFoundBoundary, RedirectBoundary, type ServerError } from './boundaries'
import { fixedMetadata, MetadataTags, readMetadata, readSiteMetadata, withLanguages, type PageHead } from './metadata'
import { withDefaultScreens } from './route-table'
import { addressOf, document, type ResolvedPage, type Segment } from './routes'

/**
 * O que a página resultou. 404 e 500 são desenhados na barreira de índice
 * `level` em `segmentChain(page)`; o que está abaixo dela não é renderizado.
 */
export type Outcome =
  { status: 200 } | { status: 404; level: number } | { status: 500; level: number; error: ServerError }

function DefaultNotFound() {
  return (
    <div className="flex min-h-[calc(100vh-57px)] flex-col items-center justify-center gap-4 text-center">
      <h1 className="text-6xl font-black text-white">404</h1>
      <p className="text-gray-400">Esta página não existe.</p>
      <a href="/" className="rounded-lg bg-white px-5 py-2 text-sm font-semibold text-black">
        Voltar ao início
      </a>
    </div>
  )
}

/** Pastas da página, da raiz para baixo. */
export const segmentChain = (page: ResolvedPage): Segment[] =>
  withDefaultScreens(page.segments, { ErrorPage: DefaultErrorPage, NotFound: DefaultNotFound })

/** Aninha, por pasta: layout > erro > loading > 404 > conteúdo. */
function renderSegments(page: ResolvedPage, outcome: Outcome): ReactNode {
  const { params, route } = page
  const chain = segmentChain(page)
  const last = outcome.status === 200 ? chain.length - 1 : outcome.level
  // Pasta e endereço de cada nível são a key: /blog/a → /blog/b troca a página (e mostra
  // o `_loading`), mas mantém montado o layout de /blog. De um grupo a outro, o layout troca.
  const parts = page.pathname.replace(/\/$/, '').split('/')
  const keyAt = (level: number) => {
    const { folder, depth = parts.length } = chain[level] ?? {}
    return `${folder}:${parts.slice(0, depth + 1).join('/')}`
  }

  let node: ReactNode = outcome.status === 200 && route ? <route.Component key={page.pathname} params={params} /> : null

  for (let level = last; level >= 0; level--) {
    const { Layout, Loading, ErrorPage, NotFound } = chain[level] ?? {}
    if (NotFound) {
      const screen = (
        <>
          <meta name="robots" content="noindex" />
          <NotFound params={params} />
        </>
      )
      node =
        outcome.status === 404 && level === last ? (
          screen
        ) : (
          <NotFoundBoundary fallback={screen}>{node}</NotFoundBoundary>
        )
    }
    if (Loading) {
      node = (
        <Suspense key={level < last ? keyAt(level + 1) : page.pathname} fallback={<Loading />}>
          <RedirectBoundary fallback={<Loading />}>{node}</RedirectBoundary>
        </Suspense>
      )
    }
    if (ErrorPage) {
      const serverError = outcome.status === 500 && level === last ? outcome.error : undefined
      node = (
        <ErrorBoundary ErrorPage={ErrorPage} serverError={serverError} lang={page.lang}>
          {node}
        </ErrorBoundary>
      )
    }
    if (Layout) node = <Layout params={params}>{node}</Layout>
    node = <Fragment key={keyAt(level)}>{node}</Fragment>
  }
  return node
}

/** Conteúdo da rota. */
export function RscPage({ page, outcome }: { page: ResolvedPage; outcome: Outcome }) {
  return (
    <AddressProvider pathname={addressOf(page)} params={page.params}>
      <RedirectBoundary>{renderSegments(page, outcome)}</RedirectBoundary>
    </AddressProvider>
  )
}

const FALLBACK_TITLE = {
  pt: { 200: appConfig.name, 404: 'Página não encontrada', 500: 'Erro' },
  en: { 200: appConfig.name, 404: 'Page not found', 500: 'Error' },
}

interface DocumentProps {
  page: ResolvedPage
  outcome: Outcome
  pluginHooksHash?: string
}

/** Documento completo. Controle client (navegação) vive no
 *  entry.browser; o body renderiza o RscPage direto. */
export function RscDocument(props: DocumentProps) {
  const { page, outcome } = props
  if (outcome.status !== 200) return readSiteMetadata(page).then((head) => drawDocument(props, head))
  const draw = (head: PageHead) => drawDocument(props, withLanguages(page, head))
  const fixed = page.route && fixedMetadata(page.route)
  return fixed ? draw(fixed) : readMetadata(page.route, page.params).then(draw)
}

function drawDocument(
  { page, outcome, pluginHooksHash }: DocumentProps,
  metadata: ReturnType<typeof withLanguages>,
): ReactNode {
  const lang = metadata.lang ?? page.lang ?? appConfig.lang
  const fallbackTitle = FALLBACK_TITLE[lang.startsWith('pt') ? 'pt' : 'en'][outcome.status]
  return (
    <html {...document.html} lang={lang}>
      <head>
        <meta charSet="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1.0" />
        {/* CSRF token NÃO vai no HTML (model Next): fica só no cookie XSRF-TOKEN,
            que o client lê. Assim o HTML é user-agnostic e cacheável em CDN.
            O cookie é setado por-request pelo rscPlugin / entry.rsc. */}
        {/* SRI-style integrity for plugin client-hooks — estável, pode cachear. */}
        {pluginHooksHash && <meta name="plugin-hooks-hash" content={pluginHooksHash} />}
        <MetadataTags {...metadata} title={metadata.title ?? fallbackTitle} />
      </head>
      <body {...document.body}>
        <RscPage page={page} outcome={outcome} />
      </body>
    </html>
  )
}
