// O <head> de cada página, a partir de `export const metadata` (ou de title e description soltos), dela e dos
// `_layout.tsx` das pastas em que está.
import { appConfig } from '../../config/system/index'
import { everyLanguage, localPath, splitLanguage } from '../../utils/page-language'
import type { PageText, ResolvedPage, RouteEntry, RouteParams, Segment } from './route-table'

export interface Metadata {
  /** Num `_layout.tsx`, `{ template: '%s | Loja', default: 'Loja' }`: o modelo dos títulos de dentro, e o de quem não tem. */
  title?: string | { template?: string; default?: string }
  description?: string
  /** Endereço oficial da página: `/blog/ola` ou completo. Não passa do `_layout.tsx` para as páginas. */
  canonical?: string
  /** Idioma desta página, se for diferente do endereço (ou de APP_LANG, num site de um idioma só). */
  lang?: string
  /** Num site com idiomas, os que esta página tem, se não forem todos. Nos outros, chame `notFound()`. */
  languages?: string[]
  /** Ex.: `noindex`, que também tira a página do sitemap.xml. */
  robots?: string
  /** Prévia em redes sociais. Título, descrição e endereço, se faltarem, são os da página. */
  openGraph?: {
    title?: string
    description?: string
    url?: string
    /** `/capa.jpg` ou endereço completo. */
    image?: string
    type?: 'website' | 'article' | (string & {})
    siteName?: string
    locale?: string
  }
  /** O X usa o openGraph; só o que for diferente vem aqui. */
  twitter?: { card?: 'summary' | 'summary_large_image'; site?: string; creator?: string }
  /** Arquivos de app/client/public. Sem `icon`, `/favicon.svg`. */
  icons?: { icon?: string; apple?: string }
  /** Para instalar o site no celular: `/manifest.webmanifest`. */
  manifest?: string
  /** Cor da barra do navegador no celular. */
  themeColor?: string
}

/** Já juntada: o título é o que vai na aba. */
export type PageHead = Omit<Metadata, 'title'> & { title?: string }

/** Fixo, ou calculado a partir dos params. */
export type PageMetadata = Metadata | ((params: RouteParams) => Metadata | Promise<Metadata>)

/** O que uma página ou um `_layout.tsx` declara. */
export interface HeadExports {
  title?: PageText | undefined
  description?: PageText | undefined
  metadata?: PageMetadata | undefined
}

/** Sem função: igual em toda visita. */
interface FixedHead {
  title?: string | undefined
  description?: string | undefined
  metadata?: Metadata | undefined
}

const isFixed = (head: HeadExports): head is FixedHead =>
  ![head.title, head.description, head.metadata].some((value) => typeof value === 'function')

const written = ({ title, description, metadata }: FixedHead): Metadata => ({
  ...(title && { title }),
  ...(description && { description }),
  ...metadata,
})

async function readOne(from: HeadExports, params: RouteParams): Promise<Metadata> {
  const read = (text?: PageText) => (typeof text === 'function' ? text(params) : text)
  const [title, description, metadata] = await Promise.all([
    read(from.title),
    read(from.description),
    typeof from.metadata === 'function' ? from.metadata(params) : from.metadata,
  ])
  return written({ title, description, metadata })
}

const headsOf = (segments: Segment[]) => segments.flatMap(({ head }) => (head ? [head] : []))

/** Da raiz para a página: a mais próxima vence. `openGraph` e `twitter` juntam campo a campo. */
function join(all: Metadata[]): PageHead {
  let template = '%s'
  let head: PageHead = {}
  for (const { title, ...own } of all) {
    const { openGraph, twitter } = head
    head = {
      ...head,
      ...own,
      ...(own.openGraph && { openGraph: { ...openGraph, ...own.openGraph } }),
      ...(own.twitter && { twitter: { ...twitter, ...own.twitter } }),
    }
    const text = typeof title === 'object' ? title.default : title
    // O modelo é o das pastas de cima: não vale para o `default` ao lado dele.
    if (text) head.title = template.replace('%s', () => text)
    if (typeof title === 'object') template = title.template ?? template
  }
  return head
}

/** O endereço oficial é de uma página só: herdado, faria do site inteiro cópias dela para os buscadores. */
function inherited({ canonical: _, openGraph, ...rest }: Metadata): Metadata {
  const { url: __, ...shared } = openGraph ?? {}
  return { ...rest, ...(openGraph && { openGraph: shared }) }
}

/** O mesmo que `readMetadata`, sem esperar, se nada ali é função. Um `await` no documento parte em dois todo envio. */
export function fixedMetadata({ segments, title, description, metadata }: RouteEntry): PageHead | undefined {
  const [layouts, own] = [headsOf(segments), { title, description, metadata }]
  if (!layouts.every(isFixed) || !isFixed(own)) return undefined
  return join([...layouts.map((head) => inherited(written(head))), written(own)])
}

export async function readMetadata(route: RouteEntry | undefined, params: RouteParams): Promise<PageHead> {
  if (!route) return {}
  const layouts = headsOf(route.segments).map(async (head) => inherited(await readOne(head, params)))
  return join(await Promise.all([...layouts, readOne(route, params)]))
}

/** 404 e erro têm título próprio e nada de prévia, mas o site continua com o mesmo ícone. */
export async function readSiteMetadata({ segments, params }: ResolvedPage): Promise<PageHead> {
  try {
    const { icons, manifest, themeColor } = join(
      await Promise.all(headsOf(segments).map((head) => readOne(head, params))),
    )
    return { ...(icons && { icons }), ...(manifest && { manifest }), ...(themeColor && { themeColor }) }
  } catch {
    return {} // pode ser justamente o que falhou
  }
}

/** Endereços da mesma página em cada idioma. */
interface Alternates {
  alternates?: string[]
}

/** Num site com idiomas, cada página é a oficial no seu, e diz onde estão as outras. */
export function withLanguages({ pathname, lang }: ResolvedPage, metadata: PageHead): PageHead & Alternates {
  if (lang === undefined) return metadata
  const { canonical = pathname, openGraph } = metadata
  return {
    ...metadata,
    canonical: localPath(canonical, lang),
    ...(openGraph?.url && { openGraph: { ...openGraph, url: localPath(openGraph.url, lang) } }),
    alternates: everyLanguage(pathname).filter((path) => existsIn(metadata, splitLanguage(path).lang)),
  }
}

/** A página foi traduzida para este idioma? */
export const existsIn = ({ languages }: PageHead, lang: string | undefined): boolean =>
  !languages || lang === undefined || languages.includes(lang)

/** Completa `/caminho` com APP_URL: redes sociais e buscadores só aceitam o endereço inteiro. */
function absolute(path?: string): string | undefined {
  return path && appConfig.url ? new URL(path, appConfig.url).href : path
}

export function MetadataTags({
  title,
  description,
  canonical,
  robots,
  openGraph,
  twitter,
  alternates,
  icons,
  manifest,
  themeColor,
}: PageHead & Alternates) {
  const image = absolute(openGraph?.image)
  const properties = openGraph && {
    'og:title': openGraph.title ?? title,
    'og:description': openGraph.description ?? description,
    'og:url': absolute(openGraph.url ?? canonical),
    'og:image': image,
    'og:type': openGraph.type ?? 'website',
    'og:site_name': openGraph.siteName,
    'og:locale': openGraph.locale,
  }
  const names = {
    description,
    robots,
    'theme-color': themeColor,
    'twitter:card': twitter?.card ?? (image ? 'summary_large_image' : undefined),
    'twitter:site': twitter?.site,
    'twitter:creator': twitter?.creator,
  }
  return (
    <>
      <title>{title}</title>
      {icons?.icon ? (
        <link rel="icon" href={icons.icon} />
      ) : (
        <link rel="icon" type="image/svg+xml" href="/favicon.svg" />
      )}
      {icons?.apple && <link rel="apple-touch-icon" href={icons.apple} />}
      {manifest && <link rel="manifest" href={manifest} />}
      {canonical && <link rel="canonical" href={absolute(canonical)} />}
      {alternates?.map((path) => (
        <link key={path} rel="alternate" hrefLang={splitLanguage(path).lang} href={absolute(path)} />
      ))}
      {alternates?.[0] && <link rel="alternate" hrefLang="x-default" href={absolute(alternates[0])} />}
      {Object.entries(names).map(([name, content]) => content && <meta key={name} name={name} content={content} />)}
      {Object.entries(properties ?? {}).map(
        ([property, content]) => content && <meta key={property} property={property} content={content} />,
      )}
    </>
  )
}
