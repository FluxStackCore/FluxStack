import type { PageProps } from '@client/src/framework/routes'

export default function Artigo({ params }: PageProps<'artigos/[slug]'>) {
  return <h1>artigo {params.slug}</h1>
}
