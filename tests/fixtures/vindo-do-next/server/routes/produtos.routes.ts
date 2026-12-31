// FluxStack: app/server/routes/produtos.routes.ts
import { Elysia, t } from 'elysia'
import { getProducts } from '@/tests/fixtures/vindo-do-next/server/services/produtos'

const Product = t.Object({ id: t.String(), name: t.String(), price: t.Number() })

export const produtosRoutes = new Elysia({ prefix: '/produtos', tags: ['Produtos'] }).get(
  '/',
  async () => ({ success: true as const, products: await getProducts() }),
  {
    response: { 200: t.Object({ success: t.Literal(true), products: t.Array(Product) }) },
    detail: { summary: 'Listar produtos', description: 'Todos os produtos do catálogo.' },
  },
)
