import { notFound, redirect } from '@client/src/framework/control-flow'
import type { PageProps } from '@client/src/framework/routes'

export default async function LatePage({ params }: PageProps) {
  await new Promise((resolve) => setTimeout(resolve, 600))
  if (params.caso === 'sumiu') notFound()
  if (params.caso === 'mudou') redirect('/artigos/b')
  if (params.caso === 'erro') throw new Error('senha-do-banco=123')
  return <h1>Chegou {params.caso}</h1>
}
