// O que as ações de conta dizem à pessoa. Fora do actions.ts, que publica como endpoint tudo que exporta.
import { reportError } from '@core/server/monitoring'
import type { EmailRequest } from '@server/auth/accountEmails'
import { MailUnavailableError } from '@server/auth/errors'

export const tooMany = (seconds: number) =>
  `Muitas tentativas. Tente de novo em ${seconds < 120 ? `${seconds} segundos` : `${Math.ceil(seconds / 60)} minutos`}.`

export const firstOf = (errors: Record<string, string>) => Object.values(errors)[0] ?? 'Dados inválidos.'

/** Pede um e-mail e diz `notice`, ou por que não deu. */
export async function askEmail(request: () => Promise<EmailRequest>, notice: string) {
  try {
    const result = await request()
    return result.ok ? { notice } : { error: tooMany(result.retryAfter) }
  } catch (error) {
    if (!(error instanceof MailUnavailableError)) throw error
    reportError(error, { source: 'action' })
    return { error: 'Este site ainda não consegue enviar e-mails. Avise quem cuida dele.' }
  }
}
