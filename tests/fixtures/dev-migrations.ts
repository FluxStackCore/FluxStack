// Roda com `bun --watch` (ver tests/integration/db/dev-migrations.test.ts): o começo do `bun run dev`, com um banco
// SQLite e a pasta de migrações do projeto passado, sem o resto do servidor.
import { join } from 'node:path'
import { Database } from 'bun:sqlite'
import { watchRestart } from '@core/dev/restart'
import { watchMigrations } from '@core/dev/watch-migrations'
import { MIGRATIONS_DIR, migrateSqlite } from '@core/server/db/migrate'

const root = process.argv[2] ?? ''
watchMigrations({ root, restart: await watchRestart(), warn: (message) => console.log(`AVISO ${message}`) })
const database = new Database(join(root, 'app.sqlite'), { create: true })
try {
  migrateSqlite(database, { app: join(root, MIGRATIONS_DIR) })
  console.log('LIGOU')
} catch (error) {
  console.log(`ERRO ${error instanceof Error ? error.message : error}`)
}
database.close()
setInterval(() => {}, 60_000)
