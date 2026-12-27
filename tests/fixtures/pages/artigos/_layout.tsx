import type { LayoutProps } from '@client/src/framework/routes'
import { Counter } from '../_widgets'

export default async function ArticlesLayout({ children, params }: LayoutProps) {
  return (
    <section data-layout="artigos" data-slug={params.slug}>
      <Counter name="artigos" />
      {children}
    </section>
  )
}
