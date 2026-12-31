// FluxStack: app/client/src/pages/conta.tsx
import { currentUser, pageRequest } from '@server/page'
import { redirect } from '@client/src/framework/control-flow'

export const cache = false // montada para cada pessoa

export default async function Conta() {
  const user = await currentUser()
  if (!user) redirect('/entrar')
  const { cookies, headers } = pageRequest() // também: searchParams, url, ip
  return (
    <p>
      Olá, {user.toJSON().name}. Tema: {cookies.get('tema') ?? 'claro'}. Idioma: {headers.get('accept-language')}
    </p>
  )
}
