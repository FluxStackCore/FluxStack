/**
 * `flux make:admin <email>`: o primeiro administrador. Fala direto com o banco do projeto, sem o servidor, e por isso
 * funciona também com o cadastro fechado (AUTH_REGISTRATION=closed).
 */
import { existsSync } from 'fs'
import { join } from 'path'
import { pathToFileURL } from 'url'
import { buildLogger } from '@core/utils/build-logger'
import type { UserProvider } from '@server/auth/contracts'
import type { CLICommand } from '../command-registry'

/** Quem cria as contas do banco: todo projeto com `--db` exporta `userProvider()` daqui. */
const ACCOUNTS = 'app/server/db/accounts.ts'

export interface NewAdmin {
  name: string
  password: string
}

/** Dá o papel `admin` à conta ou, se ela não existe, cria uma com o que `ask` responder. */
export async function makeAdmin(
  provider: UserProvider,
  typed: string,
  ask: () => Promise<NewAdmin>,
): Promise<'created' | 'promoted' | 'already'> {
  if (!provider.updateAccount)
    throw new Error('The user provider has no updateAccount: see app/server/auth/contracts.ts')
  const email = typed.trim().toLowerCase()
  if (!/^[^\s@]+@[^\s@]+$/.test(email)) throw new Error(`Not an e-mail: ${typed}`)
  const found = await provider.retrieveByCredentials({ email })
  if (found?.getRoles?.().includes('admin')) return 'already'
  const user = found ?? (await provider.createUser({ ...(await ask()), email }))
  if (!(await provider.updateAccount(user, { role: 'admin' }))) throw new Error('The account changed. Run it again')
  return found ? 'promoted' : 'created'
}

async function askInTerminal(email: string): Promise<NewAdmin> {
  if (!process.stdin.isTTY) {
    throw new Error(`There is no account for ${email}, and no terminal to ask its name and password. Sign up first`)
  }
  const { ACCOUNT_LIMITS } = await import('@server/auth/accounts')
  const { default: prompts } = await import('prompts')
  const { passwordMin: min, password: max, name: longest } = ACCOUNT_LIMITS
  const { name, password } = (await prompts([
    {
      type: 'text',
      name: 'name',
      message: `There is no account for ${email}. Name:`,
      validate: (text: string) => (text.trim() && text.length <= longest ? true : `1 to ${longest} characters`),
    },
    {
      type: 'password',
      name: 'password',
      message: 'Password:',
      validate: (text: string) => (text.length >= min && text.length <= max ? true : `${min} to ${max} characters`),
    },
  ])) as Partial<NewAdmin>
  if (!name || !password) throw new Error('Cancelled. Nothing was changed')
  return { name, password }
}

export const makeAdminCommand: CLICommand = {
  name: 'make:admin',
  description: 'Give the admin role to an account, creating it if needed',
  category: 'Project',
  usage: 'flux make:admin <email>',
  examples: ['flux make:admin ana@example.com    # Asks name and password if the account does not exist'],
  arguments: [{ name: 'email', description: 'E-mail of the account', required: true, type: 'string' }],
  handler: async ([typed]) => {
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
    const result = await makeAdmin(provider, email, () => askInTerminal(email))
    if (result === 'already') buildLogger.info(`${email} is already an admin.`)
    else if (result === 'created') buildLogger.success(`Account created: ${email} is an admin and can log in.`)
    else buildLogger.success(`${email} is now an admin. A running server sees it within a minute.`)
    // Um banco em rede deixa conexões abertas, e o comando não terminaria.
    process.exit(0)
  },
}
