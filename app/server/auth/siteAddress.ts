/** O endereço dos links que vão por e-mail, e o que falta para enviá-los. */
import { appConfig } from '@config/system/app.config'
import { serverConfig } from '@config/system/server.config'
import { mailer } from './mail'

/** Nunca o `Host` do pedido: quem pede a recuperação escolheria o domínio do link que a vítima recebe. */
export function siteAddress(): string {
  const address = appConfig.url || `http://localhost:${serverConfig.server.port}`
  return address.replace(/\/+$/, '')
}

/** Por que este servidor não pode mandar e-mail, ou null. */
export function mailProblem(): string | null {
  if (appConfig.env !== 'production') return null
  if (!mailer) return 'falta o `mailer` em app/server/auth/mail.ts'
  if (!appConfig.url) return 'falta APP_URL, o endereço público do site, que vai nos links'
  if (!/^https?:\/\//.test(appConfig.url) || !URL.canParse(appConfig.url)) {
    return `APP_URL não é um endereço completo, como https://meusite.com: ${appConfig.url}`
  }
  return null
}

/** Em desenvolvimento, sem `mailer`, o link sai no terminal: a tela avisa o dev. */
export const linksGoToTerminal = (): boolean => !mailer && appConfig.env !== 'production'
