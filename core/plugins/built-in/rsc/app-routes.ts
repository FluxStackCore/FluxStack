import type { Elysia } from 'elysia'
import { isPageRoute } from '../../../utils/page-route'

/** O app declarou esta rota? O Elysia guarda as de endereço fixo fora da árvore de busca, só na lista. */
export function hasRoute(app: Elysia, method: string, path: string): boolean {
  return [method, 'ALL', 'WS'].some(
    (kind) =>
      app.router.http.find(kind, path) != null ||
      app.routes.some((route) => route.method === kind && route.path === path),
  )
}

/** Endereço que o app atende antes das páginas: `/api-v2`, ou `/blog/feed.xml` ao lado de `blog/[slug].tsx`. */
export function ownsPath(app: Elysia, path: string): boolean {
  return (path.startsWith('/api') || !isPageRoute(path)) && hasRoute(app, 'GET', path)
}

/** Os módulos que o navegador pede ao Vite, mesmo que o app tenha uma rota `/*`. */
const VITE_OWN = /^\/(?:@|src\/|node_modules\/|\.live-stubs\/)/

/** Em dev, o que não é página vai para o Vite, menos as rotas do app: `/webhook` responde como em produção. */
export function ownsPathInDev(app: Elysia, method: string, path: string): boolean {
  return !VITE_OWN.test(path) && hasRoute(app, method, path)
}
