// Roda no Bun (ver tests/integration/db/postgres-migrate.test.ts): aplica a pasta no banco de DATABASE_URL.
//   bun tests/fixtures/postgres-migrate.ts <pasta> [prazo da trava em ms] [consulta]
import { SQL } from 'bun'
import { migratePostgres } from '@core/server/db/migrate'

const [dir = '', lockTimeout = '', query = ''] = process.argv.slice(2)
const sql = new SQL(process.env.DATABASE_URL ?? '', { max: 2 })
const started = Date.now()
try {
  const applied = await migratePostgres(sql, { app: dir }, lockTimeout ? { lockTimeoutMs: Number(lockTimeout) } : {})
  const rows: unknown[] = query ? await sql.unsafe(query) : []
  console.log(JSON.stringify({ applied, ms: Date.now() - started, rows }))
} catch (error) {
  console.log(JSON.stringify({ error: error instanceof Error ? error.message : String(error) }))
  process.exitCode = 1
}
await sql.close()
