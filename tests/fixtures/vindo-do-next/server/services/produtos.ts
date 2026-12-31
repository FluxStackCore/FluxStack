// FluxStack: app/server/services/produtos.ts
import { cached, revalidateTag } from '@server/cache'

export interface Product {
  id: string
  name: string
  price: number
}

// No lugar do seu banco.
const products: Product[] = [
  { id: '1', name: 'Caneca', price: 39 },
  { id: '2', name: 'Camiseta', price: 89 },
]

export const getProducts = cached(async () => products, { key: 'products', tags: ['products'] })

export async function renameProduct(id: string, name: string): Promise<void> {
  const product = products.find((item) => item.id === id)
  if (product) product.name = name
  await revalidateTag('products') // descarta o dado e toda página que o leu
}
