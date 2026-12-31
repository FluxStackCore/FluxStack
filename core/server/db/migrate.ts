/**
 * Migrações: arquivos `.sql` aplicados em ordem de nome, uma vez cada, com registro na tabela `migrations`.
 *
 *   migrateSqlite(database, { app: MIGRATIONS_DIR })
 *   await migratePostgres(sql, { app: MIGRATIONS_DIR })
 *
 * Cada arquivo roda numa transação própria, com a escrita do banco reservada (no Postgres, uma trava só das migrações):
 * dois servidores ligando juntos não aplicam duas vezes, e um arquivo com erro não deixa nada pela metade. Não há
 * "down": corrige-se com um arquivo novo.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import type { SQL } from 'bun'
import type { Database } from 'bun:sqlite'
import { processSingleton } from '../../utils/process-singleton'
import { serverLog } from '../../utils/server-log'

/** Relativa à pasta de onde o servidor é ligado, como o arquivo do banco. O build a copia para `dist/`. */
export const MIGRATIONS_DIR = 'app/server/db/migrations'

const TABLE = 'CREATE TABLE IF NOT EXISTS migrations (name TEXT PRIMARY KEY, applied_at TEXT NOT NULL)'

export interface MigrateOptions {
  /** Quanto esperar por outra instância que está migrando. Padrão: 10 min. */
  lockTimeoutMs?: number
}

interface Migration {
  name: string
  file: string
}

/** Os arquivos que o banco deste processo já aplicou, agora ou antes: o dev avisa quando um deles é editado. */
export const migrationsInDatabase = (): Set<string> => processSingleton('migrations-in-database', () => new Set())

function remember(migrations: Migration[]): void {
  for (const { file } of migrations) migrationsInDatabase().add(resolve(file))
}

/** `sources`: de quem é → pasta. A ordem das pastas vale; dentro de cada uma, a do nome do arquivo. */
function list(sources: Record<string, string>): Migration[] {
  return Object.entries(sources).flatMap(([owner, dir]) => {
    if (!existsSync(dir)) {
      throw new Error(
        `Pasta de migrações não encontrada: ${resolve(dir)}. Ligue o servidor da pasta do projeto ou da pasta do build.`,
      )
    }
    return readdirSync(dir)
      .filter((name) => name.endsWith('.sql'))
      .sort()
      .map((name) => ({ name: `${owner}/${name}`, file: join(dir, name) }))
  })
}

const reason = (error: unknown) => (error instanceof Error ? error.message : String(error))

const isBusy = (error: unknown) =>
  error instanceof Error && 'code' in error && String(error.code).startsWith('SQLITE_BUSY')

const pragma = (db: Database, name: string) =>
  Number(Object.values(db.query<Record<string, number>, []>(`PRAGMA ${name}`).get() ?? {})[0] ?? 0)

/** Linhas que apontam para uma linha que não existe. */
const orphans = (db: Database) =>
  db
    .query<{ table: string; rowid: number | null; parent: string; fkid: number }, []>('PRAGMA foreign_key_check')
    .all()
    .map((row) => ({ table: row.table, key: `${row.table}:${row.rowid}:${row.parent}:${row.fkid}` }))

/** SQLite (`bun:sqlite`): síncrona, roda ao abrir o banco. Devolve as que aplicou agora. */
export function migrateSqlite(db: Database, sources: Record<string, string>, options: MigrateOptions = {}): string[] {
  const deadline = Date.now() + (options.lockTimeoutMs ?? 600_000)
  let warned = false
  /** Repete enquanto o banco estiver com outro processo, até o prazo: o `busy_timeout` do app é curto para isto. */
  const patient = <T>(run: () => T): T => {
    for (;;) {
      const started = Date.now()
      try {
        return run()
      } catch (error) {
        if (!isBusy(error)) throw error
        if (Date.now() >= deadline) {
          throw new Error(
            'o banco continua em uso por outro processo. Se outra instância está migrando, espere ela terminar e ligue de novo.',
          )
        }
        if (!warned) serverLog.warn('Banco em uso por outro processo (outra instância migrando?): esperando a vez.')
        warned = true
        // Em alguns estados o SQLite recusa na hora, sem esperar o `busy_timeout`.
        if (Date.now() - started < 50) Bun.sleepSync(50)
      }
    }
  }

  const all = list(sources)
  // Sem reservar a escrita: um servidor em dia liga mesmo com uma cópia de segurança em andamento.
  const done = new Set(
    patient(() =>
      db.query("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'migrations'").get()
        ? db.query<{ name: string }, []>('SELECT name FROM migrations').all()
        : [],
    ).map((row) => row.name),
  )
  const pending = all.filter((migration) => !done.has(migration.name))
  remember(all.filter((migration) => done.has(migration.name)))
  if (pending.length === 0) return []

  const busyTimeout = pragma(db, 'busy_timeout')
  const foreignKeys = pragma(db, 'foreign_keys')
  // Dentro de uma transação o SQLite ignora este PRAGMA, por isso vem antes do BEGIN. Com as chaves ligadas, recriar
  // uma tabela (DROP e RENAME) apagaria as linhas das tabelas que apontam para ela com ON DELETE CASCADE.
  db.exec('PRAGMA foreign_keys = OFF; PRAGMA busy_timeout = 1000')
  const applied: string[] = []
  try {
    for (const { name, file } of pending) {
      try {
        patient(() => db.exec('BEGIN IMMEDIATE'))
      } catch (error) {
        throw new Error(`Migração ${name} não foi aplicada: ${reason(error)}`)
      }
      let ran = false
      try {
        db.exec(TABLE)
        // Conferido de novo com a escrita reservada: enquanto este processo esperava, outro pode ter aplicado.
        if (!db.query('SELECT 1 FROM migrations WHERE name = ?').get(name)) {
          const before = new Set(orphans(db).map((row) => row.key))
          db.exec(readFileSync(file, 'utf8'))
          if (!db.inTransaction) {
            throw new Error('o arquivo não pode ter BEGIN, COMMIT nem ROLLBACK: ele já roda numa transação')
          }
          const broken = orphans(db).filter((row) => !before.has(row.key))
          if (broken.length > 0) {
            const tables = [...new Set(broken.map((row) => row.table))].join(', ')
            throw new Error(
              `${broken.length} linha(s) de ${tables} ficariam apontando para uma linha que não existe. Numa migração as chaves estrangeiras ficam desligadas: apague ou ajuste as linhas dependentes no mesmo arquivo`,
            )
          }
          db.query('INSERT INTO migrations (name, applied_at) VALUES (?, ?)').run(name, new Date().toISOString())
          ran = true
        }
        db.exec('COMMIT')
      } catch (error) {
        if (db.inTransaction) db.exec('ROLLBACK')
        throw new Error(`Migração ${name} falhou e foi desfeita: ${reason(error)}`)
      }
      remember([{ name, file }])
      if (ran) {
        applied.push(name)
        // Banco na memória é o dos testes: sem uma linha por arquivo a cada teste.
        if (db.filename !== ':memory:') serverLog.info(`Migração aplicada: ${name}`)
      }
    }
  } finally {
    db.exec(`PRAGMA foreign_keys = ${foreignKeys ? 'ON' : 'OFF'}; PRAGMA busy_timeout = ${busyTimeout}`)
  }
  return applied
}

/** Um número só deste uso, para `pg_advisory_xact_lock`: a trava vale no banco inteiro, e sai sozinha se a conexão cair. */
const POSTGRES_LOCK = 7203116

const UNREACHABLE = /^(?:28|3D|08|57P03)/

/** Banco desligado, endereço, senha ou nome errados: o que se resolve no `.env`, e não no SQL. */
function isUnreachable(error: unknown): boolean {
  if (!(error instanceof Error)) return false
  const { code, errno } = error as Error & { code?: unknown; errno?: unknown }
  return String(code).startsWith('ERR_POSTGRES_CONNECTION') || UNREACHABLE.test(String(errno))
}

/** Postgres (cliente SQL do Bun): roda ao ligar o servidor, antes de atender. Devolve as que aplicou agora. */
export async function migratePostgres(
  sql: SQL,
  sources: Record<string, string>,
  options: MigrateOptions = {},
): Promise<string[]> {
  const deadline = Date.now() + (options.lockTimeoutMs ?? 600_000)
  const all = list(sources)
  let done: Set<string>
  try {
    // Sem a trava: um servidor em dia liga mesmo com outro no meio de uma migração demorada.
    const [{ exists } = { exists: false }]: { exists: boolean }[] =
      await sql`SELECT to_regclass('migrations') IS NOT NULL AS exists`
    const rows: { name: string }[] = exists ? await sql`SELECT name FROM migrations` : []
    done = new Set(rows.map((row) => row.name))
  } catch (error) {
    if (!isUnreachable(error)) throw error
    const { hostname, port, database } = sql.options
    throw new Error(
      `Não foi possível conectar ao Postgres em ${hostname}:${port}/${database}: ${reason(error)}. Confira DATABASE_URL e se o banco está ligado.`,
    )
  }

  remember(all.filter((migration) => done.has(migration.name)))
  let warned = false
  const applied: string[] = []
  for (const { name, file } of all.filter((migration) => !done.has(migration.name))) {
    let ran = false
    try {
      ran = await sql.begin(async (tx) => {
        for (;;) {
          const [lock]: { mine: boolean }[] = await tx`SELECT pg_try_advisory_xact_lock(${POSTGRES_LOCK}) AS mine`
          if (lock?.mine) break
          if (Date.now() >= deadline) {
            throw new Error('outra instância continua migrando. Espere ela terminar e ligue de novo.')
          }
          if (!warned) serverLog.warn('Outra instância está migrando o banco: esperando a vez.')
          warned = true
          await Bun.sleep(200)
        }
        await tx.unsafe(TABLE)
        // Conferido de novo com a trava: enquanto este processo esperava, outro pode ter aplicado.
        const [found]: unknown[] = await tx`SELECT 1 FROM migrations WHERE name = ${name}`
        if (found) return false
        const transaction = async (): Promise<string | undefined> => {
          const [row]: { id: string }[] = await tx`SELECT txid_current() AS id`
          return row?.id
        }
        const before = await transaction()
        await tx.unsafe(readFileSync(file, 'utf8'))
        if ((await transaction()) !== before) {
          throw new Error('o arquivo não pode ter BEGIN, COMMIT nem ROLLBACK: ele já roda numa transação')
        }
        await tx`INSERT INTO migrations (name, applied_at) VALUES (${name}, ${new Date().toISOString()})`
        return true
      })
    } catch (error) {
      throw new Error(`Migração ${name} falhou e foi desfeita: ${reason(error)}`)
    }
    remember([{ name, file }])
    if (ran) {
      applied.push(name)
      serverLog.info(`Migração aplicada: ${name}`)
    }
  }
  return applied
}
