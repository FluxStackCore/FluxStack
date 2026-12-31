// Rota /entrar/esqueci: pede o link para criar uma senha nova.
import { linksGoToTerminal } from '@server/auth/siteAddress'
import { AccountPage } from './AccountPage'
import { ForgotForm } from './ForgotForm'

export const title = 'Esqueci a senha'
export const nav = false

export default function Esqueci() {
  return (
    <AccountPage title="Esqueci a senha">
      <p className="mt-4 text-gray-300">
        Informe o e-mail da sua conta. Você vai receber um link para criar uma senha nova.
      </p>
      <ForgotForm />
      {linksGoToTerminal() && (
        <p className="mt-8 text-sm text-gray-400">
          Em desenvolvimento, o link aparece no terminal. Para enviar de verdade: <code>app/server/auth/mail.ts</code>.
        </p>
      )}
    </AccountPage>
  )
}
