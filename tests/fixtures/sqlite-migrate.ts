// Roda no Bun (ver tests/integration/db/migrate.test.ts). `segura <ms>` prende a escrita do banco, como uma migração
// demorada; `aplica <pasta> [prazo da trava em ms] [consulta]` abre o banco como o app e aplica a pasta.
import { Database } from 'bun:sqlite'
import { migrateSqlite } from '@core/server/db/migrate'

const [mode, first = '', lockTimeout = '', query = ''] = process.argv.slice(2)
const database = new Database(process.env.SQLITE_FILE, { create: true, strict: true })
database.exec('PRAGMA busy_timeout = 5000; PRAGMA foreign_keys = ON;')

if (mode === 'segura') {
  database.exec('BEGIN IMMEDIATE; CREATE TABLE IF NOT EXISTS outra (id INTEGER)')
  console.log('preso')
  await Bun.sleep(Number(first))
  database.exec('COMMIT')
} else {
  try {
    const applied = migrateSqlite(database, { app: first }, lockTimeout ? { lockTimeoutMs: Number(lockTimeout) } : {})
    const foreignKeys = database.query<{ foreign_keys: number }, []>('PRAGMA foreign_keys').get()?.foreign_keys
    console.log(JSON.stringify({ applied, foreignKeys, rows: query ? database.query(query).all() : [] }))
  } catch (error) {
    console.log(JSON.stringify({ error: error instanceof Error ? error.message : String(error) }))
    process.exitCode = 1
  }
}
database.close()
