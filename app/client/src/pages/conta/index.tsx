// Rota /conta: os dados de quem entrou. Montada para cada pessoa (`cache = false`).
import { linksGoToTerminal } from '@server/auth/siteAddress'
import { currentUser } from '@server/page'
import { redirect } from '../../framework/control-flow'
import { AccountPage } from '../entrar/AccountPage'
import { ChangeEmail, ChangePassword, ConfirmEmail } from './AccountForms'

export const title = 'Minha conta'
export const nav = false
export const cache = false

export default async function Conta() {
  const user = await currentUser()
  if (!user) redirect('/entrar')
  const { name, email } = user.toJSON()
  const verified = user.isEmailVerified?.() ?? false
  return (
    <AccountPage title="Minha conta">
      <dl className="mt-6 grid gap-x-6 gap-y-2 text-gray-300 sm:grid-cols-[auto_1fr]">
        <dt className="text-gray-400">Nome</dt>
        <dd className="text-white">{name}</dd>
        <dt className="text-gray-400">E-mail</dt>
        <dd className="break-words text-white">
          {email} <span className="text-sm text-gray-400">({verified ? 'confirmado' : 'não confirmado'})</span>
        </dd>
      </dl>
      {!verified && <ConfirmEmail />}
      <ChangeEmail />
      <ChangePassword />
      {linksGoToTerminal() && (
        <p className="mt-8 text-sm text-gray-400">Em desenvolvimento, os links aparecem no terminal.</p>
      )}
    </AccountPage>
  )
}
