import type { LayoutProps } from '@client/src/framework/routes'
import { Where } from './_where'

export default function SiteLayout({ children }: LayoutProps) {
  return (
    <div data-grupo="site">
      <Where />
      {children}
    </div>
  )
}
