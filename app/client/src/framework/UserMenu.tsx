'use client'
import { useSessionUser } from '../hooks/useSessionUser'
import { RscLink } from './RscLink'

/** Nome de quem entrou, ou o link para entrar. O login só muda em /entrar. */
export function UserMenu({ active }: { active: string }) {
  const user = useSessionUser(active === '/entrar')
  return (
    <RscLink href="/entrar" className="ml-auto text-sm text-gray-400 hover:text-white">
      {user ? `Olá, ${user.name}` : 'Entrar'}
    </RscLink>
  )
}
