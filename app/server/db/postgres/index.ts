/**
 * Banco Postgres do app, sem nada para instalar: é o cliente SQL do Bun.
 *
 *   import { sql } from '@server/db'
 *   const tasks = await sql`SELECT * FROM tasks WHERE project_id = ${projectId}`
 *
 * Contas, sessões e tarefas já ficam aqui (./accounts.ts, ./sessions.ts e ./jobs.ts, ligados em app/server/index.ts).
 * Tabelas suas e mudanças nas que existem: um arquivo novo em ./migrations (0002_tarefas.sql), aplicado ao ligar o servidor.
 */
import { SQL } from 'bun'
import { databaseConfig } from '@config/system/database.config'
import { migratePostgres } from '@core/server/db/migrate'
import { processSingleton } from '@core/utils/process-singleton'

/** Relativa à pasta de onde o servidor é ligado. O build a copia para `dist/`. */
const MIGRATIONS_DIR = 'app/server/db/postgres/migrations'

/** O build importa as páginas sem o banco: a falta do endereço só é erro quando alguém o usa, o que o servidor faz ao ligar. */
function withoutUrl(): SQL {
  const fail = (): never => {
    throw new Error(
      'DATABASE_URL não está definida. No .env: DATABASE_URL=postgres://usuario:senha@localhost:5432/banco',
    )
  }
  return new Proxy(fail as unknown as SQL, { get: (_, name) => (typeof name === 'string' ? fail() : undefined) })
}

const open = (): SQL =>
  databaseConfig.url ? new SQL(databaseConfig.url, { max: databaseConfig.poolMax }) : withoutUrl()

/** As conexões abrem no primeiro uso, um conjunto por processo: páginas e Server Actions rodam em outra cópia deste módulo. */
export const sql: SQL = processSingleton('postgres', open)

/** Aplica as migrações que faltam. Chamada ao ligar (app/server/index.ts): com erro, ou sem o banco, o servidor não liga. */
export const migrate = (): Promise<string[]> =>
  processSingleton('postgres-migrations', () => migratePostgres(sql, { app: MIGRATIONS_DIR }))
