// Transforma os arquivos de pages/ em rotas (lógica pura, testável sem o Vite).
// As convenções de nome estão em ./routes.ts.
import type { ComponentProps, ComponentType, ReactNode } from 'react'
import type { HeadExports, PageMetadata } from './metadata'
import {
  addressParts,
  assertOnePagePerAddress,
  fileParts,
  isGroup,
  isPageFile,
  pageParts,
} from '@core/utils/page-files'
import { canonicalPath, encodeSegment, undisguisedPath } from '@core/utils/page-route'

/** `'blog/[slug]'` → `'slug'`; `'docs/[...resto]'` → `'...resto'`. */
type ParamNames<Path extends string> = Path extends `${string}[${infer Name}]${infer Rest}`
  ? Name | ParamNames<Rest>
  : never

/**
 * Já decodificados: `/tag/promo%C3%A7%C3%A3o` → `{ nome: 'promoção' }`.
 * Com o caminho do arquivo em pages/, só os nomes que existem: `RouteParams<'blog/[slug]'>` → `{ slug: string }`.
 */
export type RouteParams<Path extends string = string> = string extends Path
  ? Record<string, string | string[]>
  : {
      [Name in ParamNames<Path> as Name extends `...${infer Rest}` ? Rest : Name]: Name extends `...${string}`
        ? string[]
        : string
    }

/** `PageProps<'blog/[slug]'>` confere os nomes dos params. */
export interface PageProps<Path extends string = string> {
  params: RouteParams<Path>
}

/** Props de `_layout.tsx`. */
export interface LayoutProps {
  params: RouteParams
  children: ReactNode
}

type TagProps<Tag extends 'html' | 'body'> = Omit<ComponentProps<Tag>, 'children' | 'lang' | 'ref'> &
  Record<`data-${string}`, string>

/** `export const document` no `_layout.tsx` da raiz: atributos do `<html>` e do `<body>`. O idioma vem da página. */
export interface PageDocument {
  html?: TagProps<'html'>
  body?: TagProps<'body'>
}

/** Props de `_error.tsx`. Em produção, `error.message` é genérica e `digest` é o código do log. */
export interface ErrorPageProps {
  error: Error & { digest?: string }
  /** Busca a página de novo no servidor e tenta mostrá-la. */
  reset: () => void
  /** Idioma da página, num site com vários. */
  lang?: string | undefined
}

/**
 * Diretiva de cache de página (override estilo Next). Por padrão o FluxStack
 * cacheia rotas públicas GET; uma página pode ajustar/desligar isso:
 *   export const cache = false                  // montada para cada pessoa: vê currentUser() e nunca é guardada
 *   export const cache = { revalidate: 120 }    // cacheia com TTL custom (s)
 *   export const cache = { tags: ['posts'] }    // sem prazo: sai com revalidateTag('posts')
 *   export const cache = { tags: ({ slug }) => ['posts', `post:${slug}`] }
 *
 * `revalidateTag`/`revalidatePath` vêm de '@server/cache' e são chamados no
 * servidor, depois de alterar o dado.
 */
export type PageCacheDirective = false | { revalidate?: number; tags?: string[] | ((params: RouteParams) => string[]) }

/** Texto fixo ou calculado a partir dos params: `({ slug }) => \`Post ${slug}\``. */
export type PageText = string | ((params: RouteParams) => string | Promise<string>)

export interface PageModule extends HeadExports {
  default: ComponentType<PageProps>
  /** `<title>` da página; se for texto fixo, também é o nome no menu. */
  title?: PageText
  /** `<meta name="description">` da página. */
  description?: PageText
  /** `<head>` completo: canonical, prévia em redes sociais, robots, idioma (ver ./metadata.tsx). */
  metadata?: PageMetadata
  /** `false` esconde do menu; texto (ou função, num site com idiomas) é o nome nele. */
  nav?: boolean | string | (() => string)
  /** Override de cache por página (ver PageCacheDirective). */
  cache?: PageCacheDirective
  /** Página dinâmica: endereços que o build já deixa prontos. Os demais são montados na visita. */
  staticParams?: StaticParams
  /** `false`: o build não gera esta página (ex.: precisa do banco, que só existe em produção). */
  prerender?: false
}

export type StaticParams = RouteParams[] | (() => RouteParams[] | Promise<RouteParams[]>)

export interface RouteEntry {
  /** path estilo express, codificado como na URL (ex: /blog/:slug, /docs/*, /pre%C3%A7os) */
  path: string
  Component: ComponentType<PageProps>
  title?: PageText
  description?: PageText
  metadata?: PageMetadata
  inNav: boolean
  navLabel: string | (() => string)
  /** regex que casa o pathname; os grupos seguem a ordem de paramNames */
  matcher: RegExp
  paramNames: { name: string; catchAll: boolean }[]
  /** true se a rota tem segmentos dinâmicos */
  dynamic: boolean
  /** Override de cache declarado pela página (undefined = comportamento padrão). */
  cache?: PageCacheDirective
  staticParams?: StaticParams | undefined
  prerender?: false | undefined
  /** Pastas com telas especiais no caminho da página, da raiz até ela. */
  segments: Segment[]
}

/** Uma pasta de pages/ e suas telas especiais. */
export interface Segment {
  /** Caminho em pages/, com os grupos: '' (raiz), 'blog', '(loja)/produto'. */
  folder: string
  /** Quantos segmentos de URL a pasta ocupa ('' = 0, 'blog' = 1). */
  depth: number
  Layout?: ComponentType<LayoutProps>
  Loading?: ComponentType
  ErrorPage?: ComponentType<ErrorPageProps>
  NotFound?: ComponentType<{ params: RouteParams }>
  /** Título, prévia e ícones do `_layout.tsx`, que as páginas de dentro herdam. */
  head?: HeadExports
}

export interface MatchResult {
  route: RouteEntry
  params: RouteParams
}

/** O que mostrar num endereço; sem `route`, a página não existe. */
export interface ResolvedPage {
  /** Sem o idioma: `/en/sobre` → `/sobre`. */
  pathname: string
  /** `undefined` num site de um idioma só. */
  lang?: string | undefined
  route?: RouteEntry
  params: RouteParams
  segments: Segment[]
}

interface SpecialModule extends HeadExports {
  default: unknown
  document?: PageDocument
}

export type PageFiles = Record<string, PageModule | SpecialModule>

const SPECIAL = {
  _layout: 'Layout',
  _loading: 'Loading',
  _error: 'ErrorPage',
  '_not-found': 'NotFound',
} as const

const CLIENT_REFERENCE = Symbol.for('react.client.reference')

function isClientComponent(value: unknown): boolean {
  return typeof value === 'function' && '$$typeof' in value && value.$$typeof === CLIENT_REFERENCE
}

/**
 * A raiz do site ganha as telas padrão que não definiu. O nível 0 fica fora dela, para quando ela própria falhar.
 * Só a raiz: num grupo, que também tem depth 0, valem as telas dela.
 */
export function withDefaultScreens(segments: Segment[], screens: Pick<Segment, 'ErrorPage' | 'NotFound'>): Segment[] {
  const defaults: Segment = { folder: '', depth: 0, ...screens }
  return [defaults, ...segments.map((s, i) => (i === 0 && s.depth === 0 ? { ...defaults, ...s } : s))]
}

/** Compila segmentos de arquivo em regex + params. `prefix`: aceita endereços abaixo deles. */
function compile(parts: string[], prefix = false): Pick<RouteEntry, 'matcher' | 'paramNames'> {
  const paramNames: RouteEntry['paramNames'] = []
  const pattern = parts
    .map((part) => {
      const [, dots, name] = /^\[(\.\.\.)?(.+)\]$/.exec(part) ?? []
      if (!name) return `/${encodeSegment(part).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`
      paramNames.push({ name, catchAll: Boolean(dots) })
      return dots ? '/(.*?)' : '/([^/]+)'
    })
    .join('')
  return { matcher: new RegExp(`^${pattern}${prefix ? '(?:/.*)?' : '/?'}$`), paramNames }
}

function readParams(
  { matcher, paramNames }: Pick<RouteEntry, 'matcher' | 'paramNames'>,
  pathname: string,
): RouteParams | null {
  const values = matcher.exec(pathname)?.slice(1)
  if (!values) return null
  return Object.fromEntries(
    paramNames.map(({ name, catchAll }, i) => {
      const raw = values[i] ?? ''
      return [name, catchAll ? raw.split('/').filter(Boolean).map(decodeURIComponent) : decodeURIComponent(raw)]
    }),
  )
}

/** Fixo antes de [param] antes de [...resto], segmento a segmento. */
function compareParts(a: string[], b: string[]): number {
  const rank = (part: string) => (part.startsWith('[...') ? 2 : part.startsWith('[') ? 1 : 0)
  for (let i = 0; i < Math.min(a.length, b.length); i++) {
    const [x, y] = [a[i] ?? '', b[i] ?? '']
    const diff = rank(x) - rank(y) || x.localeCompare(y)
    if (diff) return diff
  }
  return a.length - b.length
}

function deriveLabel(parts: string[]): string {
  const last = parts.at(-1)
  if (last === undefined) return 'Home'
  return last.charAt(0).toUpperCase() + last.slice(1)
}

const LAYOUT_EXPORTS = ['title', 'description', 'metadata', 'document']
const PAGE_EXPORTS = ['title', 'description', 'metadata', 'nav', 'cache', 'staticParams', 'prerender']

/** Quantas letras trocar, pôr ou tirar para `a` virar `b`. */
function editDistance(a: string, b: string): number {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i)
  for (const [i, x] of [...a].entries()) {
    const next = [i + 1]
    for (const [j, y] of [...b].entries()) {
      next.push(Math.min((row[j] ?? 0) + (x === y ? 0 : 1), (row[j + 1] ?? 0) + 1, (next[j] ?? 0) + 1))
    }
    row = next
  }
  return row[b.length] ?? 0
}

/** `titel` e `title` têm as mesmas letras; `metdata` está a uma de `metadata`. */
function looksLike(name: string, known: string): boolean {
  const [a, b] = [name.toLowerCase(), known.toLowerCase()]
  return [...a].sort().join('') === [...b].sort().join('') || editDistance(a, b) <= b.length / 3
}

/** `../pages/blog/index.tsx` → `pages/blog/index.tsx`. */
const shortName = (file: string) => file.replace(/^(?:\.\.\/)+/, '')

/** `export const titel` não dá erro em lugar nenhum: a página só fica sem título. */
function misspelledExports(file: string, module: object, valid = PAGE_EXPORTS): string[] {
  return Object.keys(module)
    .filter((name) => name !== 'default' && !valid.includes(name))
    .flatMap((name) => {
      const meant = valid.find((known) => looksLike(name, known))
      return meant ? [`${shortName(file)}: exporta \`${name}\`, que não faz nada. Seria \`${meant}\`?`] : []
    })
}

/** Num arquivo 'use client', cada export chega aqui como uma função que lança se for chamada. */
function readableExports<T extends object>(file: string, module: T, valid: string[], warnings: string[]): T {
  const unreadable = Object.entries(module).filter(([name, value]) => name !== 'default' && isClientComponent(value))
  const ignored = unreadable.map(([name]) => name).filter((name) => valid.includes(name))
  if (ignored.length > 0) {
    warnings.push(
      `${shortName(file)}: \`${ignored.join('`, `')}\` não vale num arquivo 'use client'; ` +
        'deixe a tela em outro arquivo e este no servidor',
    )
  }
  return { ...module, ...Object.fromEntries(unreadable.map(([name]) => [name, undefined])) }
}

/** Arquivo recém-criado, ainda vazio: só ele quebra, e o erro diz o que falta. */
const withoutComponent = (file: string) => () => {
  throw new Error(`${shortName(file)} não exporta a tela: falta \`export default function ...\``)
}

export function buildRouteTable(files: PageFiles) {
  const warnings: string[] = []
  const folders = new Map<string, Segment>()
  let document: PageDocument = {}
  const pages: { parts: string[]; folder: string[]; module: PageModule }[] = []
  assertOnePagePerAddress(Object.keys(files))

  for (const [file, module] of Object.entries(files)) {
    const parts = fileParts(file)
    const base = parts[parts.length - 1] ?? ''
    const folder = parts.slice(0, -1)

    if (base in SPECIAL) {
      if (base === '_error' && !isClientComponent(module.default)) {
        throw new Error(`${file}: a tela de erro precisa começar com 'use client'`)
      }
      const isLayout = base === '_layout'
      const valid = isLayout ? LAYOUT_EXPORTS : []
      if (isLayout) warnings.push(...misspelledExports(file, module, valid))
      const lost = LAYOUT_EXPORTS.filter((name) => name in module && !valid.includes(name))
      if (lost.length > 0) {
        warnings.push(
          `${shortName(file)}: exporta \`${lost.join('`, `')}\`, que só vale numa página ou num _layout.tsx`,
        )
      }
      const {
        default: screen,
        document: attributes,
        ...head
      } = readableExports(file, module as SpecialModule, valid, warnings)
      if (isLayout && attributes) {
        if (folder.length === 0) document = attributes
        else warnings.push(`${shortName(file)}: \`document\` só vale no _layout.tsx da raiz de pages/`)
      }
      if (isLayout && typeof head.metadata === 'object' && head.metadata.canonical) {
        warnings.push(`${shortName(file)}: \`canonical\` é o endereço de uma página só, e não passa para as de dentro`)
      }
      const key = folder.join('/')
      const segment = folders.get(key) ?? { folder: key, depth: addressParts(folder).length }
      folders.set(key, {
        ...segment,
        ...(isLayout && { head }),
        [SPECIAL[base as keyof typeof SPECIAL]]: screen,
      })
      continue
    }
    if (!isPageFile(parts)) continue
    warnings.push(...misspelledExports(file, module))
    const readable = readableExports(file, module as PageModule, PAGE_EXPORTS, warnings)
    pages.push({
      parts: pageParts(parts),
      folder,
      module: { ...readable, default: readable.default ?? withoutComponent(file) },
    })
  }

  /** Pastas com telas especiais em `folder` e acima, da raiz para baixo. */
  const segmentsOf = (folder: string[]): Segment[] =>
    Array.from({ length: folder.length + 1 }, (_, i) => folders.get(folder.slice(0, i).join('/'))).filter(
      (segment) => segment !== undefined,
    )

  const routes: RouteEntry[] = pages
    .sort((a, b) => compareParts(a.parts, b.parts))
    .map(({ parts, folder, module }) => {
      const path = `/${parts.map((p) => (p.startsWith('[...') ? '*' : p.startsWith('[') ? `:${p.slice(1, -1)}` : encodeSegment(p))).join('/')}`
      const { matcher, paramNames } = compile(parts)
      const dynamic = paramNames.length > 0
      const { title = typeof module.metadata === 'object' ? module.metadata.title : undefined } = module
      const label = typeof title === 'string' ? title : deriveLabel(parts)
      return {
        path,
        matcher,
        paramNames,
        dynamic,
        Component: module.default,
        title: module.title,
        description: module.description,
        metadata: module.metadata,
        inNav: module.nav !== false && !dynamic, // rotas dinâmicas não vão na navbar por padrão
        navLabel: typeof module.nav === 'boolean' ? label : (module.nav ?? label),
        cache: module.cache,
        staticParams: module.staticParams,
        prerender: module.prerender,
        segments: segmentsOf(folder),
      }
    })

  /** Da pasta mais funda para a raiz: a primeira que casar é a mais próxima de um endereço sem página. */
  const nearestFolders = [...folders.keys()]
    .map((key) => (key ? key.split('/') : []))
    // Um endereço sem página não diz de que grupo seria.
    .filter((folder) => !isGroup(folder.at(-1) ?? ''))
    .map((folder) => ({ parts: addressParts(folder), segments: segmentsOf(folder) }))
    .sort((a, b) => b.parts.length - a.parts.length || compareParts(a.parts, b.parts))
    .map(({ parts, segments }) => ({ ...compile(parts, true), segments }))

  /** Procura a rota que casa com um pathname, extraindo os params. */
  function matchRoute(path: string): MatchResult | undefined {
    // Codificação quebrada ou disfarçada (`/%61dmin`) não é página nenhuma.
    const pathname = undisguisedPath(path) === null ? canonicalPath(path) : null
    if (pathname === null) return undefined
    for (const route of routes) {
      const params = readParams(route, pathname)
      if (params) return { route, params }
    }
    return undefined
  }

  function resolvePage(path: string): ResolvedPage {
    const match = matchRoute(path)
    // `/sobre/` e `/sobre` dividem a mesma cópia no cache: a página não pode sair diferente.
    const pathname = (canonicalPath(path) ?? '/').replace(/(.)\/$/, '$1')
    if (match) return { pathname, ...match, segments: match.route.segments }
    for (const folder of nearestFolders) {
      const params = readParams(folder, pathname)
      if (params) return { pathname, params, segments: folder.segments }
    }
    return { pathname, params: {}, segments: [] }
  }

  return { routes, matchRoute, resolvePage, document, warnings }
}
