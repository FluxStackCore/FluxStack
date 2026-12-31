// Rota /entrar: login com Server Actions, usando o auth do app (app/server/auth).
// O HTML desta página é o mesmo para todos: ela não mostra quem está logado.
import { authConfig } from '@config/system/auth.config'
import { AccountPage } from './AccountPage'
import { LoginForm } from './LoginForm'
import { signOut } from './actions'

export const title = 'Entrar'
export const nav = false
/** AUTH_REGISTRATION é lida no servidor, e não na máquina do build. */
export const prerender = false

export default function Entrar() {
  return (
    <AccountPage title="Entrar">
      <LoginForm canRegister={authConfig.accounts.registration === 'open'} />
      <form action={signOut} className="mt-8">
        <button className="text-sm text-gray-400 underline hover:text-white">Sair da conta</button>
      </form>
    </AccountPage>
  )
}
