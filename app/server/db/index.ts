/**
 * Banco SQLite do app, sem nada para instalar: é o `bun:sqlite`.
 *
 *   import { db } from '@server/db'
 *   db().query('SELECT * FROM users').all()
 *
 * Contas e sessões já ficam aqui (./accounts.ts e ./sessions.ts, ligados em app/server/index.ts).
 * Tabelas suas: acrescente em SCHEMA.
 */
import { mkdirSync } from 'node:fs'
import { dirname } from 'node:path'
import { Database } from 'bun:sqlite'
import { databaseConfig } from '@config/system/database.config'
import { processSingleton } from '@core/utils/process-singleton'

const SCHEMA = `
  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY,
    name TEXT NOT NULL,
    email TEXT NOT NULL UNIQUE,
    password TEXT NOT NULL,
    role TEXT NOT NULL DEFAULT 'user',
    remember_token TEXT,
    created_at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS sessions (key TEXT PRIMARY KEY, value TEXT NOT NULL, expires_at INTEGER);
  CREATE INDEX IF NOT EXISTS sessions_expires_at ON sessions (expires_at);
`

function open(): Database {
  const file = databaseConfig.sqliteFile
  if (file !== ':memory:') mkdirSync(dirname(file), { recursive: true })
  const database = new Database(file, { create: true, strict: true })
  database.exec('PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 5000; PRAGMA foreign_keys = ON;')
  database.exec(SCHEMA)
  return database
}

/** Aberto no primeiro uso, um por processo: páginas e Server Actions rodam em outra cópia deste módulo. */
export const db = (): Database => processSingleton('sqlite', open)
