// Rota /entrar/confirmar-email?token=...: o link de confirmação abre aqui. Quem confirma é o botão, e não a visita:
// programas de e-mail abrem os links sozinhos para examiná-los.
import { linkWorks } from '@server/auth/action'
import { pageRequest } from '@server/page'
import { RscLink } from '../../framework/RscLink'
import type { Metadata } from '../../framework/routes'
import { AccountPage } from './AccountPage'
import { ConfirmForm } from './ConfirmForm'

export const metadata: Metadata = { title: 'Confirmar e-mail', robots: 'noindex' }
export const nav = false
export const cache = false

const link = 'text-white underline'

export default async function ConfirmarEmail() {
  const { searchParams } = pageRequest()
  if (searchParams.has('feito')) {
    return (
      <AccountPage title="E-mail confirmado">
        <p className="mt-4 text-gray-300">
          Tudo certo.{' '}
          <RscLink href="/conta" className={link}>
            Ver minha conta
          </RscLink>
        </p>
      </AccountPage>
    )
  }
  const token = searchParams.get('token') ?? ''
  if (!(await linkWorks('verify', token))) {
    return (
      <AccountPage title="Este link não vale mais">
        <p className="mt-4 text-gray-300">
          Ele venceu, já foi usado ou a conta mudou depois do pedido.{' '}
          <RscLink href="/conta" className={link}>
            Pedir outro link
          </RscLink>
        </p>
      </AccountPage>
    )
  }
  return (
    <AccountPage title="Confirmar e-mail">
      <p className="mt-4 text-gray-300">Falta só um toque para confirmar que este e-mail é seu.</p>
      <ConfirmForm token={token} />
    </AccountPage>
  )
}
