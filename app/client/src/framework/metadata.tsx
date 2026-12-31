// O <head> de cada página, a partir de `export const metadata` (ou de title e description soltos).
import { appConfig } from '@config'
import { everyLanguage, localPath, splitLanguage } from '@core/utils/page-language'
import type { PageText, ResolvedPage, RouteEntry, RouteParams } from './route-table'

export interface Metadata {
  title?: string
  description?: string
  /** Endereço oficial da página: `/blog/ola` ou completo. */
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
}

/** Fixo, ou calculado a partir dos params. */
export type PageMetadata = Metadata | ((params: RouteParams) => Metadata | Promise<Metadata>)

export async function readMetadata(route: RouteEntry | undefined, params: RouteParams): Promise<Metadata> {
  const read = (text?: PageText) => (typeof text === 'function' ? text(params) : text)
  const [title, description, metadata] = await Promise.all([
    read(route?.title),
    read(route?.description),
    typeof route?.metadata === 'function' ? route.metadata(params) : route?.metadata,
  ])
  return { ...(title && { title }), ...(description && { description }), ...metadata }
}

/** Endereços da mesma página em cada idioma. */
interface Alternates {
  alternates?: string[]
}

/** Num site com idiomas, cada página é a oficial no seu, e diz onde estão as outras. */
export function withLanguages({ pathname, lang }: ResolvedPage, metadata: Metadata): Metadata & Alternates {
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
export const existsIn = ({ languages }: Metadata, lang: string | undefined): boolean =>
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
}: Metadata & Alternates) {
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
    'twitter:card': twitter?.card ?? (image ? 'summary_large_image' : undefined),
    'twitter:site': twitter?.site,
    'twitter:creator': twitter?.creator,
  }
  return (
    <>
      <title>{title}</title>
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
