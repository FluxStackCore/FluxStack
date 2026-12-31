import type { LayoutProps } from '@client/src/framework/routes'
import { Where } from './_where'

export default function SiteLayout({ children }: LayoutProps) {
  return (
    <main data-grupo="site">
      <Where />
      {children}
    </main>
  )
}
