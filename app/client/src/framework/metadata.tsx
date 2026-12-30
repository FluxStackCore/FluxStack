// O <head> de cada página, a partir de `export const metadata` (ou de title e description soltos).
import { appConfig } from '@config'
import type { PageText, RouteEntry, RouteParams } from './route-table'

export interface Metadata {
  title?: string
  description?: string
  /** Endereço oficial da página: `/blog/ola` ou completo. */
  canonical?: string
  /** Idioma desta página. O do site é APP_LANG. */
  lang?: string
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

/** Completa `/caminho` com APP_URL: redes sociais e buscadores só aceitam o endereço inteiro. */
function absolute(path?: string): string | undefined {
  return path && appConfig.url ? new URL(path, appConfig.url).href : path
}

export function MetadataTags({ title, description, canonical, robots, openGraph, twitter }: Metadata) {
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
      {Object.entries(names).map(([name, content]) => content && <meta key={name} name={name} content={content} />)}
      {Object.entries(properties ?? {}).map(
        ([property, content]) => content && <meta key={property} property={property} content={content} />,
      )}
    </>
  )
}
