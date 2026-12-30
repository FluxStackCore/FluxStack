import type { Elysia } from 'elysia'

/** O app declarou esta rota? O Elysia guarda as de endereço fixo fora da árvore de busca, só na lista. */
export function hasRoute(app: Elysia, method: string, path: string): boolean {
  return (
    app.router.http.find(method, path) != null ||
    app.routes.some((route) => route.method === method && route.path === path)
  )
}
