// Roda no Bun (ver tests/integration/db/postgres-test-database.test.ts): o que o tests/setup.ts de um projeto
// `--db postgres` faz, e o que sobrou de uma execução anterior no banco dos testes.
import { SQL } from 'bun'
import { prepareTestDatabase } from '@core/testing/postgres'

try {
  const before = process.env.DATABASE_URL
  const url = await prepareTestDatabase()
  const sql = new SQL(url, { max: 1 })
  const [found]: { exists: boolean }[] = await sql`SELECT to_regclass('sobra') IS NOT NULL AS exists`
  await sql`CREATE TABLE sobra (id INTEGER)`
  await sql.close()
  console.log(
    JSON.stringify({
      banco: new URL(url).pathname,
      noAmbiente: process.env.DATABASE_URL === url,
      mudou: url !== before,
      sobra: found?.exists,
    }),
  )
} catch (error) {
  console.log(JSON.stringify({ error: error instanceof Error ? error.message : String(error) }))
  process.exitCode = 1
}
