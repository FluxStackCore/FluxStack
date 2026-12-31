/** Contas no Postgres: o `provider` do `initAuth()`. */
import type { Authenticatable, UserProvider } from '@server/auth/contracts'
import { AuthValidationError } from '@server/auth/errors'
import { Hash } from '@server/auth/HashManager'
import { accountChanged } from '@server/auth/live'
import { sql } from './index'

interface UserRow {
  id: number
  name: string
  email: string
  password: string
  role: string
  remember_token: string | null
  created_at: string
}

class PostgresUser implements Authenticatable {
  constructor(private readonly row: UserRow) {}

  getAuthId = () => this.row.id
  getAuthIdField = () => 'id'
  getAuthPassword = () => this.row.password
  getRoles = () => [this.row.role]
  getRememberToken = () => this.row.remember_token
  setRememberToken(token: string | null) {
    this.row.remember_token = token
  }
  toJSON() {
    const { id, name, email, role, created_at } = this.row
    return { id, name, email, role, createdAt: created_at }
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
    if (!user) throw new AuthValidationError('Email already in use', 'email')
    return user
  }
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
