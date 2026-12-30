import { currentUser } from '@server/page'
import type { LayoutProps } from '@client/src/framework/routes'

export default async function PersonalLayout({ children }: LayoutProps) {
  const user = await currentUser()
  return (
    <section>
      <p data-testid="moldura">{user?.toJSON().name ?? 'ninguém'}</p>
      {children}
    </section>
  )
}
