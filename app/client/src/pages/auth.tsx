// Página /auth (file-based). Demo Live — React normal.
import { LivePage } from '../framework/LivePage'
import { RscLink } from '../framework/RscLink'
import { AuthDemo } from '../live/AuthDemo'

export const title = 'Permissões'

export default function AuthPage() {
  return (
    <LivePage title="Permissões no Live" description="Autenticação declarativa para Live Components com $auth.">
      <AuthDemo siteLogin={<RscLink href="/entrar">Entrar no site</RscLink>} />
    </LivePage>
  )
}
