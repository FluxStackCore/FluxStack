/**
 * `flux make:admin <email>`: o primeiro administrador. Fala direto com o banco do projeto, sem o servidor, e por isso
 * funciona também com o cadastro fechado (AUTH_REGISTRATION=closed).
 */
import { existsSync } from 'fs'
import { join } from 'path'
import { buildLogger } from '../../utils/build-logger'
import { importFromProject } from '../../utils/project'
import {
  makeAdmin,
  type AccountJSON,
  type AccountStore,
  type AdminQuestions,
  type NewAdmin,
} from '../../server/first-admin'
import type { CLICommand } from '../command-registry'

/** As contas do banco: todo projeto com `--db` exporta `userProvider()` daqui. */
const ACCOUNTS = 'app/server/db/accounts.ts'

export { makeAdmin } from '../../server/first-admin'

const describe = ({ name, email, createdAt }: AccountJSON) =>
  `${name ?? 'sem nome'} <${email}>, criada em ${createdAt?.slice(0, 10) ?? 'data desconhecida'}`

/** `yes`: já respondeu que sim, com `--yes`. */
function terminalQuestions(email: string, yes: boolean): AdminQuestions {
  const inTerminal = async () => {
    const { ACCOUNT_LIMITS } = await importFromProject<{
      ACCOUNT_LIMITS: { name: number; password: number; passwordMin: number }
    }>('app/server/auth/accounts.ts')
    const { default: prompts } = await import('prompts')
    const { passwordMin: min, password: max, name: longest } = ACCOUNT_LIMITS
    const passwordQuestion = {
      type: 'password' as const,
      name: 'password',
      message: 'Senha:',
      validate: (text: string) => (text.length >= min && text.length <= max ? true : `de ${min} a ${max} caracteres`),
    }
    return { prompts, passwordQuestion, longest }
  }
  const cancelled = () => new Error('Cancelado. Nada mudou')
  return {
    create: async () => {
      if (!process.stdin.isTTY) {
        throw new Error(
          `Não há conta com ${email}, nem terminal para perguntar o nome e a senha. Crie a conta no site antes`,
        )
      }
      const { prompts, passwordQuestion, longest } = await inTerminal()
      const { name, password } = (await prompts([
        {
          type: 'text',
          name: 'name',
          message: `Não há conta com ${email}. Nome:`,
          validate: (text: string) => (text.trim() && text.length <= longest ? true : `de 1 a ${longest} caracteres`),
        },
        passwordQuestion,
      ])) as Partial<NewAdmin>
      if (!name || !password) throw cancelled()
      return { name, password }
    },
    newPassword: async (account) => {
      const risk = `${describe(account)}: ninguém confirmou este e-mail, então qualquer pessoa pode ter criado a conta`
      if (!process.stdin.isTTY) {
        throw new Error(
          `${risk}. Confirme o e-mail no site, ou rode este comando num terminal para escolher uma senha nova. Nada mudou`,
        )
      }
      buildLogger.warn(`${risk}. Escolha uma senha nova: a atual deixa de valer.`)
      const { prompts, passwordQuestion } = await inTerminal()
      const { password } = (await prompts(passwordQuestion)) as { password?: string }
      if (!password) throw cancelled()
      return password
    },
    confirm: async (account) => {
      if (yes) return true
      if (!process.stdin.isTTY) {
        throw new Error(`${describe(account)}. Não há terminal para confirmar. Rode de novo com --yes`)
      }
      const { prompts } = await inTerminal()
      const message = `${describe(account)}. Tornar esta conta admin?`
      const { sure } = (await prompts({ type: 'confirm', name: 'sure', message, initial: false })) as { sure?: boolean }
      return sure === true
    },
  }
}

export const makeAdminCommand: CLICommand = {
  name: 'make:admin',
  description: 'Dá o papel de admin a uma conta, criada se preciso',
  category: 'Projeto',
  usage: 'flux make:admin <email> [--yes]',
  examples: [
    'flux make:admin ana@example.com        # Pergunta nome e senha se a conta não existir',
    'flux make:admin ana@example.com --yes  # Sem perguntar, para scripts. O e-mail precisa estar confirmado',
  ],
  arguments: [{ name: 'email', description: 'E-mail da conta', required: true, type: 'string' }],
  options: [
    {
      name: 'yes',
      short: 'y',
      description: 'Não pergunta antes de dar o papel a uma conta que já existe',
      type: 'boolean',
    },
  ],
  handler: async ([typed], options) => {
    const file = join(process.cwd(), ACCOUNTS)
    if (!existsSync(file)) {
      throw new Error(
        `As contas deste projeto ficam na memória do servidor (não há ${ACCOUNTS}): um comando não chega até elas`,
      )
    }
    const { userProvider } = await importFromProject<{ userProvider?: () => AccountStore }>(ACCOUNTS)
    if (!userProvider) throw new Error(`${ACCOUNTS} precisa exportar userProvider(), que devolve o UserProvider`)
    const { initAuth } = await importFromProject<{ initAuth(options: { provider: AccountStore }): unknown }>(
      'app/server/auth/index.ts',
    )
    const provider = userProvider()
    // O hash da senha usa o algoritmo da configuração.
    initAuth({ provider })
    const email = String(typed)
    const result = await makeAdmin(provider, email, terminalQuestions(email, options.yes === true))
    if (result === 'already') buildLogger.info(`${email} já é admin.`)
    else if (result === 'cancelled') buildLogger.info('Cancelado. Nada mudou.')
    else if (result === 'created') buildLogger.success(`Conta criada: ${email} é admin e já pode entrar.`)
    else buildLogger.success(`${email} agora é admin. Um servidor ligado percebe em até um minuto.`)
    // Um banco em rede deixa conexões abertas, e o comando não terminaria.
    process.exit(0)
  },
}
