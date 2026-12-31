// Rota /entrar/desfazer-email?token=...: o link do aviso "O e-mail da sua conta foi trocado" abre aqui.
import { linkWorks } from '@server/auth/action'
import { pageRequest } from '@server/page'
import { RscLink } from '../../framework/RscLink'
import type { Metadata } from '../../framework/routes'
import { AccountPage } from './AccountPage'
import { UndoForm } from './ConfirmForm'

export const metadata: Metadata = { title: 'Desfazer a troca de e-mail', robots: 'noindex' }
export const nav = false
export const cache = false

export default async function DesfazerEmail() {
  const token = pageRequest().searchParams.get('token') ?? ''
  if (!(await linkWorks('undo', token))) {
    return (
      <AccountPage title="Este link não vale mais">
        <p className="mt-4 text-gray-300">
          Ele venceu ou já foi usado.{' '}
          <RscLink href="/entrar/esqueci" className="text-white underline">
            Esqueci a senha
          </RscLink>
        </p>
      </AccountPage>
    )
  }
  return (
    <AccountPage title="Desfazer a troca de e-mail">
      <p className="mt-4 text-gray-300">
        O e-mail da conta volta a ser o endereço em que você recebeu a mensagem, e quem estiver nela sai. Em seguida,
        você cria uma senha nova.
      </p>
      <UndoForm token={token} />
    </AccountPage>
  )
}
