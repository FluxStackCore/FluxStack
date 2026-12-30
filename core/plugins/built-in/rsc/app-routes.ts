import type { Elysia } from 'elysia'
import { isPageRoute } from '@core/utils/page-route'

/** O app declarou esta rota? O Elysia guarda as de endereço fixo fora da árvore de busca, só na lista. */
export function hasRoute(app: Elysia, method: string, path: string): boolean {
  return (
    app.router.http.find(method, path) != null ||
    app.routes.some((route) => route.method === method && route.path === path)
  )
}

/** Endereço que o app atende antes das páginas: `/api-v2`, ou `/blog/feed.xml` ao lado de `blog/[slug].tsx`. */
export function ownsPath(app: Elysia, path: string): boolean {
  return (path.startsWith('/api') || !isPageRoute(path)) && hasRoute(app, 'GET', path)
}
