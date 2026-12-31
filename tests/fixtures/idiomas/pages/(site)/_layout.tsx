import type { LayoutProps } from '@client/src/framework/routes'

export default function SiteLayout({ children }: LayoutProps) {
  return <main data-grupo="site">{children}</main>
}
