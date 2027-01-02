/**
 * Dar o papel `admin` a uma conta, criada se preciso. Quem usa: `flux make:admin`, no terminal, e o servidor ao ligar, com
 * `AUTH_ADMIN_EMAIL` (app/server/auth/firstAdmin.ts), porque um contêiner não tem a linha de comando.
 */
import { t } from 'elysia'
import { parseInput } from '../plugins/built-in/rsc/action-input'

/**
 * O que se usa das contas do projeto, escrito aqui porque o core não importa de `app/`. O `UserProvider` e o
 * `Authenticatable` de app/server/auth/contracts.ts cumprem.
 */
export interface AccountJSON {
  name?: string
  email?: string
  createdAt?: string
}

export interface Account {
  getRoles?(): string[]
  isEmailVerified?(): boolean
  toJSON(): AccountJSON
}

export interface AccountChanges {
  password?: string
  emailVerified?: boolean
  role?: string
}

export interface AccountStore {
  retrieveByCredentials(credentials: Record<string, unknown>): Promise<Account | null>
  createUser(data: Record<string, unknown>): Promise<Account>
  updateAccount?(user: Account, changes: AccountChanges): Promise<boolean>
}

export interface NewAdmin {
  name: string
  password: string
}

/** O que só quem administra pode responder. */
export interface AdminQuestions {
  /** Não há conta com esse e-mail. */
  create(): Promise<NewAdmin>
  /**
   * A conta existe, mas ninguém provou que o e-mail é seu: qualquer visitante pode tê-la criado, e sabe a senha. Uma senha
   * nova tira dele o acesso.
   */
  newPassword(account: AccountJSON): Promise<string>
  /** A conta existe, com o e-mail confirmado. */
  confirm(account: AccountJSON): Promise<boolean>
}

/** As telas usam o mesmo formato: uma conta com e-mail que elas recusam não conseguiria entrar. */
const Email = t.Object({ email: t.String({ format: 'email', maxLength: 200 }) })

/** Dá o papel `admin` à conta do e-mail, criada se preciso. */
export async function makeAdmin(
  provider: AccountStore,
  typed: string,
  ask: AdminQuestions,
): Promise<'created' | 'promoted' | 'already' | 'cancelled'> {
  if (!provider.updateAccount)
    throw new Error('O provider de contas não tem updateAccount: veja app/server/auth/contracts.ts')
  const input = parseInput(Email, { email: typed.trim() })
  if (!input.ok) throw new Error(`O site não aceita este e-mail: ${typed}`)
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

async function save(provider: AccountStore, user: Account, changes: AccountChanges): Promise<void> {
  if (!(await provider.updateAccount?.(user, changes))) {
    throw new Error('A conta mudou enquanto você respondia. Rode o comando de novo')
  }
}
