/** Contas no SQLite: o `provider` do `initAuth()`. */
import { SQLiteError } from 'bun:sqlite'
import type { AccountChanges, Authenticatable, UserProvider } from '@server/auth/contracts'
import { AuthValidationError } from '@server/auth/errors'
import { Hash } from '@server/auth/HashManager'
import { accountChanged } from '@server/auth/live'
import { db } from './index'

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

class SqliteUser implements Authenticatable {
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

function findUser(column: 'id' | 'email', value: string | number): SqliteUser | null {
  const row = db().query<UserRow, [string | number]>(`SELECT * FROM users WHERE ${column} = ?`).get(value)
  return row && new SqliteUser(row)
}

export class SqliteUserProvider implements UserProvider {
  async retrieveById(id: string | number) {
    return findUser('id', id)
  }

  async retrieveByCredentials({ email }: Record<string, unknown>) {
    return findUser('email', String(email))
  }

  async validateCredentials(user: Authenticatable, { password }: Record<string, unknown>) {
    return typeof password === 'string' && Hash.check(password, user.getAuthPassword())
  }

  async retrieveByToken(id: string | number, token: string) {
    const user = findUser('id', id)
    return user?.getRememberToken() === token ? user : null
  }

  async updateRememberToken(user: Authenticatable, token: string | null) {
    user.setRememberToken(token)
    db().query('UPDATE users SET remember_token = ? WHERE id = ?').run(token, user.getAuthId())
  }

  async createUser({ name, email, password }: Record<string, unknown>) {
    const hash = await Hash.make(String(password))
    const row = db()
      .query<UserRow, string[]>(
        `INSERT INTO users (name, email, password, created_at) VALUES (?, ?, ?, ?)
         ON CONFLICT (email) DO NOTHING RETURNING *`,
      )
      .get(String(name), String(email), hash, new Date().toISOString())
    if (!row) throw new AuthValidationError('Este e-mail já está em uso', 'email')
    return new SqliteUser(row)
  }

  async updateAccount(user: Authenticatable, { password, email, emailVerified, role }: AccountChanges) {
    const changes: Record<string, string | null> = {}
    if (password !== undefined) changes.password = await Hash.make(password)
    if (email !== undefined) changes.email = email
    if (emailVerified !== undefined) changes.email_verified_at = emailVerified ? new Date().toISOString() : null
    if (role !== undefined) changes.role = role
    const columns = Object.keys(changes)
    if (columns.length === 0) return true
    try {
      const { changes: found } = db()
        .query(`UPDATE users SET ${columns.map((name) => `${name} = ?`)} WHERE id = ? AND password = ? AND email = ?`)
        .run(...Object.values(changes), user.getAuthId(), user.getAuthPassword(), String(user.toJSON().email))
      return found > 0
    } catch (error) {
      if (!(error instanceof SQLiteError) || error.code !== 'SQLITE_CONSTRAINT_UNIQUE') throw error
      throw new AuthValidationError('Este e-mail já está em uso', 'email')
    }
  }
}

/** As contas deste banco, para o `bun run cli make:admin`, que roda sem o servidor. */
export const userProvider = (): UserProvider => new SqliteUserProvider()

/** O papel aparece em `$auth` e em `static auth = { roles: ['admin'] }`. Vale já nas telas que a pessoa tem abertas. */
export async function setRole(userId: string | number, role: string): Promise<void> {
  db().query('UPDATE users SET role = ? WHERE id = ?').run(role, userId)
  await accountChanged(userId)
}

/**
 * Troca a senha de qualquer conta, sem conferir a atual: para um administrador. Encerra todas as sessões da pessoa. Para ela
 * trocar a própria, `changeOwnPassword()`, de `@server/auth/action`.
 */
export async function changePassword(userId: string | number, password: string): Promise<void> {
  db()
    .query('UPDATE users SET password = ? WHERE id = ?')
    .run(await Hash.make(password), userId)
  await accountChanged(userId)
}
