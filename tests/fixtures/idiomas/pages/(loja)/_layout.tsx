import type { LayoutProps } from '@client/src/framework/routes'

export default function ShopLayout({ children }: LayoutProps) {
  return <main data-grupo="loja">{children}</main>
}
