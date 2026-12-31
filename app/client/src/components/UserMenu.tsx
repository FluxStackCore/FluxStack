'use client'
import { usePathname } from '../framework/address'
import { RscLink } from '../framework/RscLink'
import { useSessionUser } from '../hooks/useSessionUser'

/** Nome de quem entrou, ou o link para entrar. O login só muda em /entrar. */
export function UserMenu({ href }: { href: string }) {
  const user = useSessionUser(usePathname() === href)
  return (
    <RscLink href={href} className="ml-auto text-sm text-gray-400 hover:text-white">
      {user ? `Olá, ${user.name}` : 'Entrar'}
    </RscLink>
  )
}
