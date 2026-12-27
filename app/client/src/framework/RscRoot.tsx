// SERVER COMPONENTS do site FluxStack via RSC — agora com roteamento FILE-BASED.
//
// O dev NÃO edita este arquivo para adicionar páginas: basta criar um arquivo em
// app/client/src/pages/ (ver framework/routes.ts). Aqui só montamos a casca
// (navbar + a página que casa com o pathname) a partir do mapa descoberto.
import '../index.css' // Tailwind + temas
import { Fragment, Suspense, type ReactNode } from 'react'
import { DefaultErrorPage, ErrorBoundary, NotFoundBoundary, RedirectBoundary, type ServerError } from './boundaries'
import { RscNav } from './RscNav'
import type { PageText, ResolvedPage, Segment } from './routes'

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

const defaults: Segment = { depth: 0, ErrorPage: DefaultErrorPage, NotFound: DefaultNotFound }

/**
 * Pastas da página, da raiz para baixo. As telas padrão aparecem dentro do layout
 * raiz e, se ele próprio falhar, fora dele (nível 0).
 */
export function segmentChain(page: ResolvedPage): Segment[] {
  return [defaults, ...page.segments.map((segment) => (segment.depth === 0 ? { ...defaults, ...segment } : segment))]
}

/** Aninha, por pasta: layout > erro > loading > 404 > conteúdo. */
function renderSegments(page: ResolvedPage, outcome: Outcome): ReactNode {
  const { params, route } = page
  const chain = segmentChain(page)
  const last = outcome.status === 200 ? chain.length - 1 : outcome.level
  // O endereço de cada nível é a key: /blog/a → /blog/b troca a página (e mostra
  // o `_loading`), mas mantém montado o layout de /blog.
  const parts = page.pathname.replace(/\/$/, '').split('/')
  const keyAt = (level: number) => parts.slice(0, (chain[level]?.depth ?? parts.length) + 1).join('/') || '/'

  let node: ReactNode = outcome.status === 200 && route ? <route.Component key={page.pathname} params={params} /> : null

  for (let level = last; level >= 0; level--) {
    const { Layout, Loading, ErrorPage, NotFound } = chain[level] ?? defaults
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
        <ErrorBoundary ErrorPage={ErrorPage} serverError={serverError}>
          {node}
        </ErrorBoundary>
      )
    }
    if (Layout) node = <Layout params={params}>{node}</Layout>
    node = <Fragment key={keyAt(level)}>{node}</Fragment>
  }
  return node
}

/** Conteúdo da rota (nav + página). */
export function RscPage({ page, outcome }: { page: ResolvedPage; outcome: Outcome }) {
  return (
    <RedirectBoundary>
      <RscNav active={page.pathname} />
      {renderSegments(page, outcome)}
    </RedirectBoundary>
  )
}

const FALLBACK_TITLE = { 200: 'FluxStack', 404: 'Página não encontrada', 500: 'Erro' }

async function PageHead({ page, outcome }: { page: ResolvedPage; outcome: Outcome }) {
  const read = (text?: PageText) =>
    outcome.status !== 200 ? undefined : typeof text === 'function' ? text(page.params) : text
  const [title, description] = await Promise.all([read(page.route?.title), read(page.route?.description)])
  return (
    <>
      <title>{title ?? FALLBACK_TITLE[outcome.status]}</title>
      {description && <meta name="description" content={description} />}
    </>
  )
}

/** Documento completo. Controle client (navegação + keep-alive WS) vive no
 *  entry.browser; o body renderiza o RscPage direto. */
export function RscDocument({
  page,
  outcome,
  pluginHooksHash,
}: {
  page: ResolvedPage
  outcome: Outcome
  pluginHooksHash?: string
}) {
  return (
    <html lang="pt-BR">
      <head>
        <meta charSet="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1.0" />
        {/* CSRF token NÃO vai no HTML (model Next): fica só no cookie XSRF-TOKEN,
            que o client lê. Assim o HTML é user-agnostic e cacheável em CDN.
            O cookie é setado por-request pelo rscPlugin / entry.rsc. */}
        {/* SRI-style integrity for plugin client-hooks — estável, pode cachear. */}
        {pluginHooksHash && <meta name="plugin-hooks-hash" content={pluginHooksHash} />}
        <link rel="icon" type="image/svg+xml" href="/favicon.svg" />
        <PageHead page={page} outcome={outcome} />
      </head>
      <body>
        <RscPage page={page} outcome={outcome} />
      </body>
    </html>
  )
}
