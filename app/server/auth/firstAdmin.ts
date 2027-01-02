/**
 * O primeiro administrador de um site no ar. Ponha `AUTH_ADMIN_EMAIL` e `AUTH_ADMIN_PASSWORD` no ambiente e reinicie:
 * - não há conta com o e-mail: ela é criada, já confirmada, com essa senha;
 * - há, sem o e-mail confirmado: a senha passa a ser essa, porque um estranho pode tê-la criado e sabe a atual;
 * - há, confirmada: só ganha o papel, com a senha que tinha.
 *
 * Quem já é admin não muda: a senha trocada no site continua valendo. Com a linha de comando à mão, use `make:admin`.
 */
import { makeAdmin } from '@core/server/first-admin'
import { reportError } from '@core/server/monitoring'
import { serverLog } from '@core/utils/server-log'
import { authConfig } from '@config/system/auth.config'
import { ACCOUNT_LIMITS, accountsProvider } from './accounts'

export async function firstAdmin(): Promise<void> {
  const { adminEmail: email, adminPassword: password } = authConfig.accounts
  if (!email) return
  const chosen = async () => {
    const { passwordMin: min, password: max } = ACCOUNT_LIMITS
    if (password.length >= min && password.length <= max) return password
    throw new Error(`AUTH_ADMIN_PASSWORD precisa ter de ${min} a ${max} caracteres`)
  }
  try {
    const result = await makeAdmin(accountsProvider(), email, {
      create: async () => ({ name: 'Admin', password: await chosen() }),
      newPassword: chosen,
      confirm: async () => true,
    })
    if (result === 'already') return
    serverLog.warn(
      `[login] ${email} agora é admin. Entre no site, troque a senha e tire AUTH_ADMIN_EMAIL e AUTH_ADMIN_PASSWORD do ambiente.`,
    )
  } catch (error) {
    // O site atende do mesmo jeito. Outro servidor ligando junto pode ter criado a conta antes.
    reportError(error, { source: 'route', name: 'primeiro administrador' })
  }
}
