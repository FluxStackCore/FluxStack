/**
 * `flux make:admin <email>`: o primeiro administrador. Fala direto com o banco do projeto, sem o servidor, e por isso
 * funciona também com o cadastro fechado (AUTH_REGISTRATION=closed).
 */
import { existsSync } from 'fs'
import { join } from 'path'
import { pathToFileURL } from 'url'
import { buildLogger } from '@core/utils/build-logger'
import { parseInput } from '@core/plugins/built-in/rsc/action-input'
import type { AccountChanges, Authenticatable, AuthenticatableJSON, UserProvider } from '@server/auth/contracts'
import { t } from 'elysia'
import type { CLICommand } from '../command-registry'

/** As contas do banco: todo projeto com `--db` exporta `userProvider()` daqui. */
const ACCOUNTS = 'app/server/db/accounts.ts'

export interface NewAdmin {
  name: string
  password: string
}

/** O que só quem está no terminal pode responder. */
export interface AdminQuestions {
  /** Não há conta com esse e-mail. */
  create(): Promise<NewAdmin>
  /**
   * A conta existe, mas ninguém provou que o e-mail é seu: qualquer visitante pode tê-la criado, e sabe a senha. Uma senha
   * nova tira dele o acesso.
   */
  newPassword(account: AuthenticatableJSON): Promise<string>
  /** A conta existe, com o e-mail confirmado. */
  confirm(account: AuthenticatableJSON): Promise<boolean>
}

/** As telas usam o mesmo formato: uma conta com e-mail que elas recusam não conseguiria entrar. */
const Email = t.Object({ email: t.String({ format: 'email', maxLength: 200 }) })

/** Dá o papel `admin` à conta do e-mail, criada se preciso. */
export async function makeAdmin(
  provider: UserProvider,
  typed: string,
  ask: AdminQuestions,
): Promise<'created' | 'promoted' | 'already' | 'cancelled'> {
  if (!provider.updateAccount)
    throw new Error('The user provider has no updateAccount: see app/server/auth/contracts.ts')
  const input = parseInput(Email, { email: typed.trim() })
  if (!input.ok) throw new Error(`Not an e-mail the site accepts: ${typed}`)
  const email = input.data.email.toLowerCase()

  const found = await provider.retrieveByCredentials({ email })
  if (!found) {
    const user = await provider.createUser({ ...(await ask.create()), email })
    await save(provider, user, { role: 'admin', emailVerified: true })
    return 'created'
  }
  if (!found.isEmailVerified?.()) {
    const password = await ask.newPassword(found.toJSON())
    await save(provider, found, { role: 'admin', password, emailVerified: true })
    return 'promoted'
  }
  if (found.getRoles?.().includes('admin')) return 'already'
  if (!(await ask.confirm(found.toJSON()))) return 'cancelled'
  await save(provider, found, { role: 'admin' })
  return 'promoted'
}

async function save(provider: UserProvider, user: Authenticatable, changes: AccountChanges): Promise<void> {
  if (!(await provider.updateAccount?.(user, changes))) {
    throw new Error('The account changed while you were answering. Run it again')
  }
}

const describe = ({ name, email, createdAt }: AuthenticatableJSON) =>
  `${name ?? 'no name'} <${email}>, created ${createdAt?.slice(0, 10) ?? 'at an unknown date'}`

/** `yes`: já respondeu que sim, com `--yes`. */
function terminalQuestions(email: string, yes: boolean): AdminQuestions {
  const inTerminal = async () => {
    const { ACCOUNT_LIMITS } = await import('@server/auth/accounts')
    const { default: prompts } = await import('prompts')
    const { passwordMin: min, password: max, name: longest } = ACCOUNT_LIMITS
    const passwordQuestion = {
      type: 'password' as const,
      name: 'password',
      message: 'Password:',
      validate: (text: string) => (text.length >= min && text.length <= max ? true : `${min} to ${max} characters`),
    }
    return { prompts, passwordQuestion, longest }
  }
  const cancelled = () => new Error('Cancelled. Nothing was changed')
  return {
    create: async () => {
      if (!process.stdin.isTTY) {
        throw new Error(`There is no account for ${email}, and no terminal to ask its name and password. Sign up first`)
      }
      const { prompts, passwordQuestion, longest } = await inTerminal()
      const { name, password } = (await prompts([
        {
          type: 'text',
          name: 'name',
          message: `There is no account for ${email}. Name:`,
          validate: (text: string) => (text.trim() && text.length <= longest ? true : `1 to ${longest} characters`),
        },
        passwordQuestion,
      ])) as Partial<NewAdmin>
      if (!name || !password) throw cancelled()
      return { name, password }
    },
    newPassword: async (account) => {
      const risk = `${describe(account)}: nobody confirmed this e-mail, so anyone may have created the account`
      if (!process.stdin.isTTY) {
        throw new Error(
          `${risk}. Confirm the e-mail on the site, or run this in a terminal to choose a new password. Nothing was changed`,
        )
      }
      buildLogger.warn(`${risk}. Choose a new password: the current one stops working.`)
      const { prompts, passwordQuestion } = await inTerminal()
      const { password } = (await prompts(passwordQuestion)) as { password?: string }
      if (!password) throw cancelled()
      return password
    },
    confirm: async (account) => {
      if (yes) return true
      if (!process.stdin.isTTY) {
        throw new Error(`${describe(account)}. No terminal to confirm. Run again with --yes`)
      }
      const { prompts } = await inTerminal()
      const message = `${describe(account)}. Make this account an admin?`
      const { sure } = (await prompts({ type: 'confirm', name: 'sure', message, initial: false })) as { sure?: boolean }
      return sure === true
    },
  }
}

export const makeAdminCommand: CLICommand = {
  name: 'make:admin',
  description: 'Give the admin role to an account, creating it if needed',
  category: 'Project',
  usage: 'flux make:admin <email> [--yes]',
  examples: [
    'flux make:admin ana@example.com        # Asks name and password if the account does not exist',
    'flux make:admin ana@example.com --yes  # No confirmation, for scripts. The e-mail must be confirmed',
  ],
  arguments: [{ name: 'email', description: 'E-mail of the account', required: true, type: 'string' }],
  options: [
    {
      name: 'yes',
      short: 'y',
      description: 'Do not ask before giving the role to an existing account',
      type: 'boolean',
    },
  ],
  handler: async ([typed], options) => {
    const file = join(process.cwd(), ACCOUNTS)
    if (!existsSync(file)) {
      throw new Error(
        `The accounts of this project live in the memory of the server (there is no ${ACCOUNTS}): a command cannot reach them`,
      )
    }
    const { userProvider } = (await import(pathToFileURL(file).href)) as { userProvider?: () => UserProvider }
    if (!userProvider) throw new Error(`${ACCOUNTS} has to export userProvider(), which returns the UserProvider`)
    const { initAuth } = await import('@server/auth')
    const provider = userProvider()
    // O hash da senha usa o algoritmo da configuração.
    initAuth({ provider })
    const email = String(typed)
    const result = await makeAdmin(provider, email, terminalQuestions(email, options.yes === true))
    if (result === 'already') buildLogger.info(`${email} is already an admin.`)
    else if (result === 'cancelled') buildLogger.info('Cancelled. Nothing was changed.')
    else if (result === 'created') buildLogger.success(`Account created: ${email} is an admin and can log in.`)
    else buildLogger.success(`${email} is now an admin. A running server sees it within a minute.`)
    // Um banco em rede deixa conexões abertas, e o comando não terminaria.
    process.exit(0)
  },
}
