/** Contas no Postgres: o `provider` do `initAuth()`. */
import type { AccountChanges, Authenticatable, UserProvider } from '@server/auth/contracts'
import { AuthValidationError } from '@server/auth/errors'
import { Hash } from '@server/auth/HashManager'
import { accountChanged } from '@server/auth/live'
import { migrate, sql } from './index'

interface UserRow {
  id: number
  name: string
  email: string
  password: string
  role: string
  email_verified_at: string | null
  remember_token: string | null
  created_at: string
}

class PostgresUser implements Authenticatable {
  constructor(private readonly row: UserRow) {}

  getAuthId = () => this.row.id
  getAuthIdField = () => 'id'
  getAuthPassword = () => this.row.password
  getRoles = () => [this.row.role]
  isEmailVerified = () => this.row.email_verified_at !== null
  getRememberToken = () => this.row.remember_token
  setRememberToken(token: string | null) {
    this.row.remember_token = token
  }
  toJSON() {
    const { id, name, email, role, created_at } = this.row
    return { id, name, email, role, emailVerified: this.isEmailVerified(), createdAt: created_at }
  }
}

const first = ([row]: UserRow[]) => (row ? new PostgresUser(row) : null)

export class PostgresUserProvider implements UserProvider {
  async retrieveById(id: string | number) {
    return first(await sql`SELECT * FROM users WHERE id = ${Number(id)}`)
  }

  async retrieveByCredentials({ email }: Record<string, unknown>) {
    return first(await sql`SELECT * FROM users WHERE email = ${String(email)}`)
  }

  async validateCredentials(user: Authenticatable, { password }: Record<string, unknown>) {
    return typeof password === 'string' && Hash.check(password, user.getAuthPassword())
  }

  async retrieveByToken(id: string | number, token: string) {
    const user = await this.retrieveById(id)
    return user?.getRememberToken() === token ? user : null
  }

  async updateRememberToken(user: Authenticatable, token: string | null) {
    user.setRememberToken(token)
    await sql`UPDATE users SET remember_token = ${token} WHERE id = ${Number(user.getAuthId())}`
  }

  async createUser({ name, email, password }: Record<string, unknown>) {
    const hash = await Hash.make(String(password))
    const user = first(
      await sql`
      INSERT INTO users (name, email, password, created_at)
      VALUES (${String(name)}, ${String(email)}, ${hash}, ${new Date().toISOString()})
      ON CONFLICT (email) DO NOTHING RETURNING *`,
    )
    if (!user) throw new AuthValidationError('Este e-mail já está em uso', 'email')
    return user
  }

  async updateAccount(user: Authenticatable, { password, email, emailVerified, role }: AccountChanges) {
    const changes: Record<string, string | null> = {}
    if (password !== undefined) changes.password = await Hash.make(password)
    if (email !== undefined) changes.email = email
    if (emailVerified !== undefined) changes.email_verified_at = emailVerified ? new Date().toISOString() : null
    if (role !== undefined) changes.role = role
    if (Object.keys(changes).length === 0) return true
    try {
      const found: unknown[] = await sql`
        UPDATE users SET ${sql(changes)}
        WHERE id = ${Number(user.getAuthId())} AND password = ${user.getAuthPassword()}
          AND email = ${String(user.toJSON().email)}
        RETURNING id`
      return found.length > 0
    } catch (error) {
      // 23505: o índice único do e-mail.
      if (!(error instanceof Error) || !('errno' in error) || error.errno !== '23505') throw error
      throw new AuthValidationError('Este e-mail já está em uso', 'email')
    }
  }
}

/**
 * As contas deste banco, para o `bun run cli make:admin`, que roda sem o servidor: as migrações que faltam são
 * aplicadas antes da primeira consulta.
 */
export function userProvider(): UserProvider {
  const migrated = migrate()
  return new Proxy(new PostgresUserProvider(), {
    get(provider, name) {
      const method: unknown = Reflect.get(provider, name)
      if (typeof method !== 'function') return method
      return async (...args: unknown[]): Promise<unknown> => {
        await migrated
        return Reflect.apply(method, provider, args)
      }
    },
  })
}

/** O papel aparece em `$auth` e em `static auth = { roles: ['admin'] }`. Vale já nas telas que a pessoa tem abertas. */
export async function setRole(userId: string | number, role: string): Promise<void> {
  await sql`UPDATE users SET role = ${role} WHERE id = ${Number(userId)}`
  await accountChanged(userId)
}

/**
 * Encerra as sessões da pessoa em todos os aparelhos. Confira a senha atual antes (`actionGuard().validate()`); para quem
 * trocou continuar no site, entre de novo com `login()`.
 */
export async function changePassword(userId: string | number, password: string): Promise<void> {
  await sql`UPDATE users SET password = ${await Hash.make(password)} WHERE id = ${Number(userId)}`
  await accountChanged(userId)
}
