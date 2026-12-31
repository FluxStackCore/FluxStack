/** Sessões no Postgres: o `sessionStore` do `initAuth()`. Quem entrou continua logado depois de um deploy, em qualquer servidor. */
import type { CacheDriver } from '@server/cache/contracts'
import { sql } from './index'

export class PostgresSessionStore implements CacheDriver {
  constructor() {
    // Com o banco fora do ar, a limpeza fica para a próxima volta.
    setInterval(() => void this.gc().catch(() => undefined), 60_000).unref()
  }

  async get<T = unknown>(key: string): Promise<T | null> {
    const [row]: { value: string }[] = await sql`
      SELECT value FROM sessions WHERE key = ${key} AND (expires_at IS NULL OR expires_at > ${Date.now()})`
    return row ? (JSON.parse(row.value) as T) : null
  }

  async set<T = unknown>(key: string, value: T, ttlSeconds?: number): Promise<void> {
    const expiresAt = ttlSeconds ? Date.now() + ttlSeconds * 1000 : null
    await sql`
      INSERT INTO sessions (key, value, expires_at) VALUES (${key}, ${JSON.stringify(value)}, ${expiresAt})
      ON CONFLICT (key) DO UPDATE SET value = excluded.value, expires_at = excluded.expires_at`
  }

  async has(key: string): Promise<boolean> {
    return (await this.get(key)) !== null
  }

  async delete(key: string): Promise<boolean> {
    const deleted: unknown[] = await sql`DELETE FROM sessions WHERE key = ${key} RETURNING key`
    return deleted.length > 0
  }

  async flush(): Promise<void> {
    await sql`DELETE FROM sessions`
  }

  async increment(key: string, amount = 1): Promise<number> {
    await sql`DELETE FROM sessions WHERE key = ${key} AND expires_at <= ${Date.now()}`
    const [row]: { value: string }[] = await sql`
      INSERT INTO sessions (key, value) VALUES (${key}, ${String(amount)})
      ON CONFLICT (key) DO UPDATE SET value = CAST(CAST(sessions.value AS BIGINT) + ${amount} AS TEXT)
      RETURNING value`
    return Number(row?.value ?? amount)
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
    await sql`DELETE FROM sessions WHERE expires_at <= ${Date.now()}`
  }
}
