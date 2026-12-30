/** Sessões no SQLite: o `sessionStore` do `initAuth()`. Quem entrou continua logado depois de um deploy. */
import type { CacheDriver } from '@server/cache/contracts'
import { db } from './index'

const VALID = '(expires_at IS NULL OR expires_at > ?)'

export class SqliteSessionStore implements CacheDriver {
  constructor() {
    setInterval(() => void this.gc(), 60_000).unref()
  }

  async get<T = unknown>(key: string): Promise<T | null> {
    const row = db()
      .query<{ value: string }, [string, number]>(`SELECT value FROM sessions WHERE key = ? AND ${VALID}`)
      .get(key, Date.now())
    return row && (JSON.parse(row.value) as T)
  }

  async set<T = unknown>(key: string, value: T, ttlSeconds?: number): Promise<void> {
    db()
      .query('INSERT OR REPLACE INTO sessions (key, value, expires_at) VALUES (?, ?, ?)')
      .run(key, JSON.stringify(value), ttlSeconds ? Date.now() + ttlSeconds * 1000 : null)
  }

  async has(key: string): Promise<boolean> {
    return (await this.get(key)) !== null
  }

  async delete(key: string): Promise<boolean> {
    return db().query('DELETE FROM sessions WHERE key = ?').run(key).changes > 0
  }

  async flush(): Promise<void> {
    db().exec('DELETE FROM sessions')
  }

  async increment(key: string, amount = 1): Promise<number> {
    db().query('DELETE FROM sessions WHERE key = ? AND expires_at <= ?').run(key, Date.now())
    const row = db()
      .query<{ value: number }, [string, number]>(
        `INSERT INTO sessions (key, value) VALUES (?, ?)
         ON CONFLICT (key) DO UPDATE SET value = value + excluded.value RETURNING CAST(value AS INTEGER) AS value`,
      )
      .get(key, amount)
    return row?.value ?? amount
  }

  decrement(key: string, amount = 1): Promise<number> {
    return this.increment(key, -amount)
  }

  async remember<T = unknown>(key: string, ttlSeconds: number, callback: () => Promise<T>): Promise<T> {
    const found = await this.get<T>(key)
    if (found !== null) return found
    const value = await callback()
    await this.set(key, value, ttlSeconds)
    return value
  }

  async gc(): Promise<void> {
    db().query('DELETE FROM sessions WHERE expires_at <= ?').run(Date.now())
  }
}
