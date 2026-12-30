/** Contas no SQLite: o `provider` do `initAuth()`. */
import type { Authenticatable, UserProvider } from '@server/auth/contracts'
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
  remember_token: string | null
  created_at: string
}

class SqliteUser implements Authenticatable {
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
    if (!row) throw new AuthValidationError('Email already in use', 'email')
    return new SqliteUser(row)
  }
}

/** O papel aparece em `$auth` e em `static auth = { roles: ['admin'] }`. Vale já nas telas que a pessoa tem abertas. */
export async function setRole(userId: string | number, role: string): Promise<void> {
  db().query('UPDATE users SET role = ? WHERE id = ?').run(role, userId)
  await accountChanged(userId)
}

/**
 * Encerra as sessões da pessoa em todos os aparelhos. Confira a senha atual antes (`actionGuard().validate()`); para quem
 * trocou continuar no site, entre de novo com `login()`.
 */
export async function changePassword(userId: string | number, password: string): Promise<void> {
  db()
    .query('UPDATE users SET password = ? WHERE id = ?')
    .run(await Hash.make(password), userId)
  await accountChanged(userId)
}
