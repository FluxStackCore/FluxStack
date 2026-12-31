// Dois processos num banco novo: `segura` cria o arquivo e fica com ele por um instante; `abre` liga o app nele.
import { Database } from 'bun:sqlite'
import { db } from '@server/db'

if (process.argv[2] === 'segura') {
  const other = new Database(process.env.SQLITE_FILE, { create: true })
  other.exec('BEGIN IMMEDIATE; CREATE TABLE outra (id INTEGER)')
  console.log('preso')
  await Bun.sleep(1500)
  other.exec('COMMIT')
} else {
  const { journal_mode } = db().query<{ journal_mode: string }, []>('PRAGMA journal_mode').get() ?? {}
  console.log(`${journal_mode} ${db().query('SELECT * FROM users').all().length}`)
}
