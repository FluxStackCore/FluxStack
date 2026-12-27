// Endereços que o `bun run build` gera (ver core/build/prerender.ts).
import { staticPath } from '@core/plugins/built-in/rsc/static-path'
import { routes } from './routes'

export async function prerenderPaths(): Promise<string[]> {
  const paths = new Set<string>()
  for (const route of routes) {
    if (route.cache === false || route.prerender === false) continue
    if (!route.dynamic) {
      paths.add(route.path)
      continue
    }
    try {
      const list = typeof route.staticParams === 'function' ? await route.staticParams() : route.staticParams
      for (const params of list ?? []) paths.add(staticPath(route, params))
    } catch (error) {
      throw new Error(`staticParams de ${route.path}: ${error instanceof Error ? error.message : String(error)}`, {
        cause: error,
      })
    }
  }
  return [...paths]
}
