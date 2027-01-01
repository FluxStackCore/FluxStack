// File-based routing — descoberta automática de páginas (com rotas dinâmicas).
//
// O dev cria um arquivo em app/client/src/pages/ exportando default um componente
// React. Ele vira uma rota automaticamente. SEM editar RscRoot, entries, nav.
//
// Convenção de nomes (relativo a pages/):
//   index.tsx          -> /
//   sobre.tsx          -> /sobre
//   blog/index.tsx     -> /blog
//   blog/[slug].tsx    -> /blog/:slug        (dinâmica — params.slug)
//   user/[id].tsx      -> /user/:id          (dinâmica — params.id)
//   docs/[...rest].tsx -> /docs/*            (catch-all — params.rest = array)
//   (loja)/carrinho.tsx -> /carrinho         (grupo: organiza e tem telas próprias, sem aparecer no endereço)
//
// A página recebe `{ params }` como prop (funciona em server E client component)
// e pode ser `async`. No client, também pode usar useParams() (ver ParamsContext).
//
// Telas especiais, em qualquer pasta, valem para ela e as de dentro:
//   _layout.tsx     moldura; recebe { children, params } e persiste na navegação. O da raiz também aceita
//                   export const document = { html: { className }, body: { className } }
//   _loading.tsx    aparece enquanto a página (async) não fica pronta
//   _error.tsx      'use client'; recebe { error, reset }
//   _not-found.tsx  endereço inexistente ou notFound() (ver ./control-flow)
// Qualquer outro nome com `_`, e arquivos em PascalCase, não viram rota.
//
// Metadata opcional: export const metadata = { title, description, canonical, openGraph, robots, lang },
// fixo ou função dos params (ver ./metadata.tsx); ou só export const title = '...' ou ({ slug }) => `Post ${slug}`;
// export const description = (idem); export const nav = false|'Label'.
import { createElement, Fragment, type ComponentType } from 'react'
import { localPath, setPages, splitLanguage } from '../../utils/page-language'
import type { I18n } from './i18n'
import { buildRouteTable, type PageDocument, type PageFiles, type ResolvedPage, type RouteEntry } from './route-table'

export type { Metadata, PageMetadata } from './metadata'
export type {
  ErrorPageProps,
  LayoutProps,
  MatchResult,
  PageCacheDirective,
  PageDocument,
  PageModule,
  PageProps,
  PageText,
  ResolvedPage,
  RouteEntry,
  RouteParams,
  Segment,
  StaticParams,
} from './route-table'

/** A partir da raiz do Vite, app/client: este arquivo pode estar em node_modules. */
const loaders = import.meta.glob<PageFiles[string]>('/src/pages/**/*.tsx')

/** Site em vários idiomas: só se o projeto tiver este arquivo (ver ./i18n.tsx). */
const [messages] = Object.values(import.meta.glob<{ i18n?: I18n }>('/src/messages/index.ts', { eager: true }))
export const i18n = messages?.i18n
if (messages && !i18n) throw new Error('messages/index.ts precisa de `export const i18n = createI18n(...)`')

let table = buildRouteTable({})
export let routes: RouteEntry[] = []
/** O que o `_layout.tsx` da raiz diz do <html> e do <body>. */
export let document: PageDocument = {}
export let warnings: string[] = []
/** Arquivo de pages/ que não carregou → o erro. O build para e diz quais são. */
export let brokenPages: Record<string, unknown> = {}

/** Uma página com defeito mostra o erro só quando é aberta; as outras seguem. */
function brokenPage(file: string, error: unknown): PageFiles[string] {
  // A tela que mostraria o erro é a própria que não carregou.
  if (file.endsWith('/_error.tsx')) throw error
  brokenPages[file.replace(/^(?:\/src\/|(?:\.\.\/)+)/, '')] = error
  const Broken = () => {
    throw error
  }
  return { default: Broken, nav: false }
}

/** O CSS que a página importa, direto ou não: `PageStyles` é posto em cada uma pelo build (core/build/vite-plugins.ts). */
function withStyles(module: PageFiles[string] & { PageStyles?: ComponentType }): PageFiles[string] {
  const { PageStyles, ...page } = module
  if (!PageStyles || typeof page.default !== 'function') return page
  const Page = page.default as ComponentType<object>
  const Styled = (props: object) => createElement(Fragment, null, createElement(PageStyles), createElement(Page, props))
  return { ...page, default: Styled }
}

/**
 * Cada página é um arquivo à parte, com o CSS dela. Quem espera é o entry.rsc.tsx: com um `await` no topo deste
 * arquivo, uma página que importasse algo daqui esperaria por ele e ele por ela.
 */
export async function loadPages(): Promise<void> {
  brokenPages = {}
  const files = Object.entries(loaders).map(
    async ([file, load]) => [file, await load().then(withStyles, (error: unknown) => brokenPage(file, error))] as const,
  )
  table = buildRouteTable(Object.fromEntries(await Promise.all(files)))
  routes = table.routes
  document = table.document
  /** `pages/en.tsx` num site com o idioma `en`: quem abre `/en` vê a página inicial em inglês. */
  const hidden = routes.filter(({ path }) => splitLanguage(path).path !== path)
  warnings = [
    ...table.warnings,
    ...(i18n?.warnings ?? []),
    ...hidden.map(({ path }) => `${path}: nunca abre, porque o endereço é o de um idioma`),
  ]
  if (import.meta.env.DEV) for (const warning of warnings) console.warn(`[páginas] ${warning}`)
}

/** Há uma página neste endereço, sem o idioma? `[nome].tsx` na raiz não conta: atenderia todo arquivo. */
setPages((path) => /^\/[^:*]/.test(table.matchRoute(path)?.route.path ?? ''))

export const matchRoute = (address: string) => table.matchRoute(splitLanguage(address).path)

export function resolvePage(address: string): ResolvedPage {
  const { lang, path } = splitLanguage(address)
  return { ...table.resolvePage(path), lang }
}

/** O endereço completo da página, com o idioma. */
export const addressOf = ({ pathname, lang }: ResolvedPage) => localPath(pathname, lang)
