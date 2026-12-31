// FluxStack: app/client/src/pages/produtos/[id].tsx
import { getProducts } from '@/tests/fixtures/vindo-do-next/server/services/produtos'
import { notFound } from '@client/src/framework/control-flow'
import type { Metadata, PageProps, RouteParams } from '@client/src/framework/routes'
import { RenameForm } from './RenameForm'

type Params = RouteParams<'produtos/[id]'> // { id: string }, tirado do nome do arquivo

const find = async (id: string) => (await getProducts()).find((product) => product.id === id)

export const metadata = async ({ id }: Params): Promise<Metadata> => ({ title: (await find(id))?.name ?? 'Produto' })
export const staticParams = async () => (await getProducts()).map(({ id }) => ({ id }))

export default async function Produto({ params }: PageProps<'produtos/[id]'>) {
  const product = await find(params.id)
  if (!product) notFound()
  return (
    <article>
      <h1>{product.name}</h1>
      <RenameForm id={product.id} />
    </article>
  )
}
