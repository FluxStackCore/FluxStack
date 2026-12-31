/**
 * Tarefas em segundo plano no Postgres: o que está na fila continua nela depois de um deploy ou de uma queda, e vários
 * servidores dividem a mesma fila sem repetir tarefa.
 */
import { MAX_FAILED, type ClaimedJob, type FailedJob, type JobClaim, type JobStore } from '@core/server/jobs'
import { sql } from './index'

/** Trava de `pg_advisory_xact_lock` para quem pega tarefa: um servidor por vez olha a fila. */
const CLAIM_LOCK = 7203117

interface JobRow {
  id: number
  name: string
  payload: string
  attempts: number
  cron: string | null
}

export class PostgresJobStore implements JobStore {
  readonly durable = true

  /** Não entra na transação de quem chama: para gravar a tarefa junto com os dados, use `sql.begin` e um INSERT em `jobs`. */
  async add(name: string, payload: string, runAt: number): Promise<number> {
    const [row]: { id: number }[] = await sql`
      INSERT INTO jobs (name, payload, run_at) VALUES (${name}, ${payload}, ${runAt}) RETURNING id`
    return row?.id ?? 0
  }

  async schedule(name: string, cron: string | null, runAt: number): Promise<void> {
    await sql.begin(async (tx) => {
      await tx`DELETE FROM jobs WHERE name = ${name} AND cron IS NOT NULL AND cron IS DISTINCT FROM ${cron}`
      if (cron === null) return
      await tx`INSERT INTO jobs (name, payload, run_at, cron) VALUES (${name}, 'null', ${runAt}, ${cron})
               ON CONFLICT (name) WHERE cron IS NOT NULL DO NOTHING`
    })
  }

  /**
   * Com a trava, cada servidor vê o que o anterior acabou de pegar: dois nunca pegam a mesma, e uma tarefa `single` nunca
   * começa em dois ao mesmo tempo.
   */
  async claim({ names, singles, now, until }: JobClaim): Promise<ClaimedJob | null> {
    if (names.length === 0) return null
    // `IN ()` não é SQL: sem nenhuma `single`, um nome que nenhuma tarefa tem.
    const single = singles.length > 0 ? singles : ['']
    return sql.begin(async (tx) => {
      await tx`SELECT pg_advisory_xact_lock(${CLAIM_LOCK})`
      const [job]: JobRow[] = await tx`
        UPDATE jobs SET running = 1, attempts = attempts + 1, run_at = ${until}
        WHERE id = (
          SELECT id FROM jobs AS next
          WHERE run_at <= ${now} AND name IN ${sql(names)}
            AND NOT (name IN ${sql(single)}
              AND EXISTS (SELECT 1 FROM jobs WHERE name = next.name AND running = 1 AND run_at > ${now}))
          ORDER BY run_at, id LIMIT 1
        )
        RETURNING id, name, payload, attempts, cron`
      return job ?? null
    })
  }

  async renew(ids: number[], until: number): Promise<void> {
    if (ids.length > 0) await sql`UPDATE jobs SET run_at = ${until} WHERE running = 1 AND id IN ${sql(ids)}`
  }

  async nextAt(names: string[]): Promise<number | null> {
    if (names.length === 0) return null
    const [row]: { at: string | null }[] = await sql`SELECT MIN(run_at) AS at FROM jobs WHERE name IN ${sql(names)}`
    return row?.at == null ? null : Number(row.at)
  }

  async finish({ id, attempts }: ClaimedJob): Promise<void> {
    await sql`DELETE FROM jobs WHERE id = ${id} AND attempts = ${attempts} AND running = 1`
  }

  async release({ id, attempts }: ClaimedJob, runAt: number, nextAttempts: number): Promise<void> {
    await sql`UPDATE jobs SET running = 0, run_at = ${runAt}, attempts = ${nextAttempts}
              WHERE id = ${id} AND attempts = ${attempts} AND running = 1`
  }

  async fail({ id, attempts }: ClaimedJob, error: string, now: number): Promise<void> {
    await sql.begin(async (tx) => {
      // A repetição continua marcada: o que vai para a lista é uma cópia.
      const copied: unknown[] = await tx`
        INSERT INTO jobs (name, payload, attempts, error, failed_at)
        SELECT name, payload, attempts, ${error}, ${now} FROM jobs
        WHERE id = ${id} AND attempts = ${attempts} AND running = 1
        RETURNING id`
      if (copied.length === 0) return
      await tx`DELETE FROM jobs WHERE id = ${id} AND cron IS NULL`
      await tx`DELETE FROM jobs WHERE id IN
               (SELECT id FROM jobs WHERE failed_at IS NOT NULL ORDER BY failed_at DESC, id DESC OFFSET ${MAX_FAILED})`
    })
  }

  async failed(limit: number): Promise<FailedJob[]> {
    const rows: (Omit<FailedJob, 'failedAt'> & { failed_at: string })[] = await sql`
      SELECT id, name, attempts, error, failed_at FROM jobs
      WHERE failed_at IS NOT NULL ORDER BY failed_at DESC, id DESC LIMIT ${limit}`
    return rows.map(({ failed_at, ...job }) => ({ ...job, failedAt: Number(failed_at) }))
  }

  async retry(id: number, now: number): Promise<boolean> {
    const rows: unknown[] = await sql`
      UPDATE jobs SET run_at = ${now}, attempts = 0, error = NULL, failed_at = NULL
      WHERE id = ${id} AND failed_at IS NOT NULL RETURNING id`
    return rows.length > 0
  }

  async counts(now: number): Promise<{ waiting: number; running: number; failed: number }> {
    const [row]: Record<'waiting' | 'running' | 'failed', string>[] = await sql`
      SELECT COUNT(failed_at) AS failed, COUNT(*) FILTER (WHERE running = 1 AND run_at > ${now}) AS running,
             COUNT(*) FILTER (WHERE failed_at IS NULL AND NOT (running = 1 AND run_at > ${now})) AS waiting
      FROM jobs`
    return { waiting: Number(row?.waiting), running: Number(row?.running), failed: Number(row?.failed) }
  }
}
