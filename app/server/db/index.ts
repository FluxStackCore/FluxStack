/**
 * Banco SQLite do app, sem nada para instalar: é o `bun:sqlite`.
 *
 *   import { db } from '@server/db'
 *   db().query('SELECT * FROM users').all()
 *
 * Contas, sessões e tarefas já ficam aqui (./accounts.ts, ./sessions.ts e ./jobs.ts, ligados em app/server/index.ts).
 * Tabelas suas e mudanças nas que existem: um arquivo novo em ./migrations (0002_tarefas.sql), aplicado ao abrir o banco.
 */
import { mkdirSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { Database } from 'bun:sqlite'
import { databaseConfig } from '@config/system/database.config'
import { MIGRATIONS_DIR, migrateSqlite } from '@core/server/db/migrate'
import { processSingleton } from '@core/utils/process-singleton'

function open(): Database {
  const file = databaseConfig.sqliteFile
  // `resolve`: no Windows, o `mkdirSync` do Bun recusa '.' e '..' (SQLITE_FILE=copia.sqlite).
  if (file !== ':memory:') mkdirSync(dirname(resolve(file)), { recursive: true })
  const database = new Database(file, { create: true, strict: true })
  database.exec('PRAGMA busy_timeout = 5000; PRAGMA foreign_keys = ON;')
  // Dois servidores ligando juntos: um aplica as migrações, e o outro espera. O WAL vem depois: a troca de modo com os
  // dois disputando o arquivo falha sem esperar.
  migrateSqlite(database, { app: MIGRATIONS_DIR })
  // Com WAL, NORMAL não corrompe o banco: numa queda de energia, as últimas gravações podem se perder. O padrão espera
  // o disco a cada uma, com o servidor inteiro parado.
  database.exec('PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL')
  return database
}

/** Aberto no primeiro uso, um por processo: páginas e Server Actions rodam em outra cópia deste módulo. */
export const db = (): Database => processSingleton('sqlite', open)
