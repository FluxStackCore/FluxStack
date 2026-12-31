// Endereços conhecidos: os que o `bun run build` gera (ver core/build/prerender.ts) e os do sitemap.xml.
import { localPath, onPage } from '@core/utils/page-language'
import { staticPath } from '@core/plugins/built-in/rsc/static-path'
import { isControlFlow } from './control-flow'
import { existsIn, readMetadata } from './metadata'
import type { RouteEntry, RouteParams } from './route-table'
import { i18n, routes } from './routes'

interface Address {
  path: string
  params: RouteParams
  lang?: string
}

/** Os de cada idioma. `staticParams` roda uma vez para cada um, e pode dar uma lista diferente. */
async function addresses(route: RouteEntry): Promise<Address[]> {
  if (!i18n) return addressesIn(route)
  const lists = i18n.langs.map(async (lang) => {
    const list = await onPage({ pathname: route.path, lang }, () => addressesIn(route))
    return list.map(({ path, params }) => ({ path: localPath(path, lang), params, lang }))
  })
  return (await Promise.all(lists)).flat()
}

/** O endereço da página ou, se ela é dinâmica, um para cada item de `staticParams`. */
async function addressesIn(route: RouteEntry): Promise<Address[]> {
  if (!route.dynamic) return [{ path: route.path, params: {} }]
  try {
    const list = typeof route.staticParams === 'function' ? await route.staticParams() : route.staticParams
    return (list ?? []).map((params) => ({ path: staticPath(route, params), params }))
  } catch (error) {
    throw new Error(`staticParams de ${route.path}: ${error instanceof Error ? error.message : String(error)}`, {
      cause: error,
    })
  }
}

export async function prerenderPaths(): Promise<string[]> {
  const paths = new Set<string>()
  for (const route of routes) {
    if (route.cache === false || route.prerender === false) continue
    for (const { path, params, lang } of await addresses(route)) {
      // Se a leitura falhar, a página entra, e é ao montá-la que o build mostra o erro.
      const metadata = lang
        ? await onPage({ pathname: path, lang }, () => readMetadata(route, params)).catch(() => ({}))
        : {}
      if (existsIn(metadata, lang)) paths.add(path)
    }
  }
  return [...paths]
}

/** As páginas do menu e as de `staticParams`; `nav = false` e `robots: 'noindex'` ficam de fora. */
export async function sitemapPaths(): Promise<string[]> {
  const paths: string[] = []
  for (const route of routes) {
    if (!route.inNav && !route.dynamic) continue
    for (const { path, params, lang } of await addresses(route)) {
      const metadata = await onPage({ pathname: path, lang }, () => readMetadata(route, params)).catch(
        (error: unknown) => {
          // notFound(): não existe mais. `cache = false`: o título depende de quem visita, e aqui não há ninguém.
          if (!isControlFlow(error) && route.cache !== false) console.error(`[RSC] sitemap.xml sem ${path}:`, error)
          return null // uma página com defeito não tira as outras do sitemap
        },
      )
      if (metadata && !metadata.robots?.includes('noindex') && existsIn(metadata, lang)) paths.push(path)
    }
  }
  return paths
}
