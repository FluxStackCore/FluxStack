import './_moldura.css'
import type { LayoutProps } from '@client/src/framework/routes'

export default function Moldura({ children }: LayoutProps) {
  return <main className="da-moldura">{children}</main>
}
