// Rota /entrar: login com Server Actions, usando o auth do app (app/server/auth).
// O HTML desta página é o mesmo para todos: ela não mostra quem está logado.
import { LoginForm } from './LoginForm'
import { signOut } from './actions'

export const title = 'Entrar'
export const nav = false

export default function Entrar() {
  return (
    <div className="relative min-h-[calc(100vh-57px)] px-4 py-10">
      <div className="absolute inset-0 app-grid-bg opacity-70" />
      <div className="relative z-10 mx-auto max-w-3xl">
        <h1 className="text-4xl font-semibold text-white">Entrar</h1>
        <LoginForm />
        <form action={signOut} className="mt-8">
          <button className="text-sm text-gray-400 underline hover:text-white">Sair da conta</button>
        </form>
      </div>
    </div>
  )
}
