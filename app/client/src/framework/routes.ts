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
//   _layout.tsx     moldura; recebe { children, params } e persiste na navegação
//   _loading.tsx    aparece enquanto a página (async) não fica pronta
//   _error.tsx      'use client'; recebe { error, reset }
//   _not-found.tsx  endereço inexistente ou notFound() (ver ./control-flow)
// Qualquer outro nome com `_`, e arquivos em PascalCase, não viram rota.
//
// Metadata opcional: export const metadata = { title, description, canonical, openGraph, robots, lang },
// fixo ou função dos params (ver ./metadata.tsx); ou só export const title = '...' ou ({ slug }) => `Post ${slug}`;
// export const description = (idem); export const nav = false|'Label'.
import { buildRouteTable, type PageFiles } from './route-table'

export type { Metadata, PageMetadata } from './metadata'
export type {
  ErrorPageProps,
  LayoutProps,
  MatchResult,
  PageCacheDirective,
  PageModule,
  PageProps,
  PageText,
  ResolvedPage,
  RouteEntry,
  RouteParams,
  Segment,
  StaticParams,
} from './route-table'

const files = import.meta.glob<PageFiles[string]>('../pages/**/*.tsx', { eager: true })

export const { routes, matchRoute, resolvePage, warnings } = buildRouteTable(files)

if (import.meta.env.DEV) for (const warning of warnings) console.warn(`[páginas] ${warning}`)
