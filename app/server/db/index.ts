/**
 * Banco SQLite do app, sem nada para instalar: é o `bun:sqlite`.
 *
 *   import { db } from '@server/db'
 *   db().query('SELECT * FROM users').all()
 *
 * Contas, sessões e tarefas já ficam aqui (./accounts.ts, ./sessions.ts e ./jobs.ts, ligados em app/server/index.ts).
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
  -- run_at: hora de rodar, ou até quando é de quem pegou (running = 1), ou NULL nas que falharam
  CREATE TABLE IF NOT EXISTS jobs (
    id INTEGER PRIMARY KEY,
    name TEXT NOT NULL,
    payload TEXT NOT NULL,
    run_at INTEGER,
    running INTEGER NOT NULL DEFAULT 0,
    attempts INTEGER NOT NULL DEFAULT 0,
    cron TEXT,
    error TEXT,
    failed_at INTEGER
  );
  CREATE INDEX IF NOT EXISTS jobs_run_at ON jobs (run_at);
`

function open(): Database {
  const file = databaseConfig.sqliteFile
  if (file !== ':memory:') mkdirSync(dirname(file), { recursive: true })
  const database = new Database(file, { create: true, strict: true })
  database.exec('PRAGMA busy_timeout = 5000; PRAGMA foreign_keys = ON;')
  // Dois servidores ligando juntos num arquivo novo: um cria as tabelas, e o outro espera. O WAL vem depois: a troca
  // de modo com os dois disputando o arquivo falha sem esperar.
  database.transaction(() => database.exec(SCHEMA)).immediate()
  // Com WAL, NORMAL não corrompe o banco: numa queda de energia, as últimas gravações podem se perder. O padrão espera
  // o disco a cada uma, com o servidor inteiro parado.
  database.exec('PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL')
  return database
}

/** Aberto no primeiro uso, um por processo: páginas e Server Actions rodam em outra cópia deste módulo. */
export const db = (): Database => processSingleton('sqlite', open)
