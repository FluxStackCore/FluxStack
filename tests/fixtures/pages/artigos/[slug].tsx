import { notFound, redirect } from '@client/src/framework/control-flow'
import type { Metadata, PageProps, RouteParams } from '@client/src/framework/routes'
import { BreakOnClick, Counter } from '../_widgets'

export const title = async ({ slug }: RouteParams) => `Artigo ${slug}`
export const description = ({ slug }: RouteParams) => `Sobre ${slug}`
export const metadata = ({ slug }: RouteParams): Metadata => ({
  canonical: `/artigos/${slug}`,
  lang: 'en',
  openGraph: { type: 'article', image: '/capa.jpg' },
})
export const staticParams = [{ slug: 'a' }]

export default async function Article({ params }: PageProps) {
  await Promise.resolve()
  if (params.slug === 'sumiu') notFound()
  if (params.slug === 'mudou') redirect('/artigos/b?de=mudou')
  if (params.slug === 'erro') throw new Error('senha-do-banco=123')
  return (
    <>
      <h1>Artigo {params.slug}</h1>
      <Counter name="pagina" />
      <BreakOnClick />
    </>
  )
}
