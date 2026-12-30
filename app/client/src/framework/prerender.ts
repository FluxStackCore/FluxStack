// Endereços conhecidos: os que o `bun run build` gera (ver core/build/prerender.ts) e os do sitemap.xml.
import { staticPath } from '@core/plugins/built-in/rsc/static-path'
import { isControlFlow } from './control-flow'
import { readMetadata } from './metadata'
import type { RouteEntry, RouteParams } from './route-table'
import { routes } from './routes'

/** O endereço da página ou, se ela é dinâmica, um para cada item de `staticParams`. */
async function addresses(route: RouteEntry): Promise<{ path: string; params: RouteParams }[]> {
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
    for (const { path } of await addresses(route)) paths.add(path)
  }
  return [...paths]
}

/** As páginas do menu e as de `staticParams`; `nav = false` e `robots: 'noindex'` ficam de fora. */
export async function sitemapPaths(): Promise<string[]> {
  const paths: string[] = []
  for (const route of routes) {
    if (!route.inNav && !route.dynamic) continue
    for (const { path, params } of await addresses(route)) {
      const metadata = await readMetadata(route, params).catch((error: unknown) => {
        // notFound(): não existe mais. `cache = false`: o título depende de quem visita, e aqui não há ninguém.
        if (!isControlFlow(error) && route.cache !== false) console.error(`[RSC] sitemap.xml sem ${path}:`, error)
        return null // uma página com defeito não tira as outras do sitemap
      })
      if (metadata && !metadata.robots?.includes('noindex')) paths.push(path)
    }
  }
  return paths
}
