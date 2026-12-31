import type { PageProps } from '@client/src/framework/routes'

export default function Docs({ params }: PageProps<'docs/[...resto]'>) {
  return <h1>docs {params.resto.join('+')}</h1>
}
