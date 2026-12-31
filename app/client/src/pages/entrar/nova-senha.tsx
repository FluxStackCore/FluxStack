// Rota /entrar/nova-senha?token=...: o link de "Esqueci a senha" abre aqui.
import { linkWorks } from '@server/auth/action'
import { pageRequest } from '@server/page'
import { RscLink } from '../../framework/RscLink'
import type { Metadata } from '../../framework/routes'
import { AccountPage } from './AccountPage'
import { NewPasswordForm } from './NewPasswordForm'

export const metadata: Metadata = { title: 'Criar senha nova', robots: 'noindex' }
export const nav = false
export const cache = false

const link = 'text-white underline'

export default async function NovaSenha() {
  const { searchParams } = pageRequest()
  if (searchParams.has('feito')) {
    return (
      <AccountPage title="Senha trocada">
        <p className="mt-4 text-gray-300">
          Quem estava na sua conta em outros aparelhos saiu.{' '}
          <RscLink href="/entrar" className={link}>
            Entrar com a senha nova
          </RscLink>
        </p>
      </AccountPage>
    )
  }
  const token = searchParams.get('token') ?? ''
  if (!(await linkWorks('reset', token))) {
    return (
      <AccountPage title="Este link não vale mais">
        <p className="mt-4 text-gray-300">
          Ele venceu, já foi usado ou a senha mudou depois do pedido.{' '}
          <RscLink href="/entrar/esqueci" className={link}>
            Pedir outro link
          </RscLink>
        </p>
      </AccountPage>
    )
  }
  return (
    <AccountPage title="Criar senha nova">
      <p className="mt-4 text-gray-300">Quem estiver na sua conta em outros aparelhos vai sair.</p>
      <NewPasswordForm token={token} />
    </AccountPage>
  )
}
