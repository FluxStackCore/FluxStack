/** Tarefas em segundo plano no SQLite: o que está na fila continua nela depois de um deploy ou de uma queda. */
import { MAX_FAILED, type ClaimedJob, type FailedJob, type JobClaim, type JobStore } from '@core/server/jobs'
import { db } from './index'

/** Ainda é de quem pegou? */
const OWNED = 'id = ? AND attempts = ? AND running = 1'

export class SqliteJobStore implements JobStore {
  readonly durable = true

  async add(name: string, payload: string, runAt: number): Promise<number> {
    const { lastInsertRowid } = db()
      .query('INSERT INTO jobs (name, payload, run_at) VALUES (?, ?, ?)')
      .run(name, payload, runAt)
    return Number(lastInsertRowid)
  }

  async schedule(name: string, cron: string | null, runAt: number): Promise<void> {
    db().transaction(() => {
      db().query('DELETE FROM jobs WHERE name = ? AND cron IS NOT NULL AND cron IS NOT ?').run(name, cron)
      if (cron === null) return
      db()
        .query(`INSERT INTO jobs (name, payload, run_at, cron) SELECT $name, 'null', $runAt, $cron
                WHERE NOT EXISTS (SELECT 1 FROM jobs WHERE name = $name AND cron IS NOT NULL)`)
        .run({ name, cron, runAt })
    })()
  }

  /** Um comando só: dois processos nunca pegam a mesma. */
  async claim({ names, singles, now, until }: JobClaim): Promise<ClaimedJob | null> {
    return db()
      .query<ClaimedJob, Record<string, string | number>>(
        `UPDATE jobs SET running = 1, attempts = attempts + 1, run_at = $until
         WHERE id = (
           SELECT id FROM jobs AS next
           WHERE run_at <= $now AND name IN (SELECT value FROM json_each($names))
             AND NOT (name IN (SELECT value FROM json_each($singles))
               AND EXISTS (SELECT 1 FROM jobs WHERE name = next.name AND running = 1 AND run_at > $now))
           ORDER BY run_at, id LIMIT 1
         )
         RETURNING id, name, payload, attempts, cron`,
      )
      .get({ names: JSON.stringify(names), singles: JSON.stringify(singles), now, until })
  }

  async renew(ids: number[], until: number): Promise<void> {
    db()
      .query('UPDATE jobs SET run_at = ? WHERE running = 1 AND id IN (SELECT value FROM json_each(?))')
      .run(until, JSON.stringify(ids))
  }

  async nextAt(names: string[]): Promise<number | null> {
    const row = db()
      .query<{ at: number | null }, [string]>(
        'SELECT MIN(run_at) AS at FROM jobs WHERE name IN (SELECT value FROM json_each(?))',
      )
      .get(JSON.stringify(names))
    return row?.at ?? null
  }

  async finish({ id, attempts }: ClaimedJob): Promise<void> {
    db().query(`DELETE FROM jobs WHERE ${OWNED}`).run(id, attempts)
  }

  async release({ id, attempts }: ClaimedJob, runAt: number, nextAttempts: number): Promise<void> {
    db()
      .query(`UPDATE jobs SET running = 0, run_at = ?, attempts = ? WHERE ${OWNED}`)
      .run(runAt, nextAttempts, id, attempts)
  }

  async fail({ id, attempts }: ClaimedJob, error: string, now: number): Promise<void> {
    db().transaction(() => {
      // A repetição continua marcada: o que vai para a lista é uma cópia.
      const { changes } = db()
        .query(`INSERT INTO jobs (name, payload, attempts, error, failed_at)
                SELECT name, payload, attempts, ?, ? FROM jobs WHERE ${OWNED}`)
        .run(error, now, id, attempts)
      if (changes === 0) return
      db().query('DELETE FROM jobs WHERE id = ? AND cron IS NULL').run(id)
      db()
        .query(`DELETE FROM jobs WHERE id IN
                (SELECT id FROM jobs WHERE failed_at IS NOT NULL ORDER BY failed_at DESC, id DESC LIMIT -1 OFFSET ?)`)
        .run(MAX_FAILED)
    })()
  }

  async failed(limit: number): Promise<FailedJob[]> {
    return db()
      .query<FailedJob, [number]>(
        `SELECT id, name, attempts, error, failed_at AS failedAt FROM jobs
         WHERE failed_at IS NOT NULL ORDER BY failed_at DESC, id DESC LIMIT ?`,
      )
      .all(limit)
  }

  async retry(id: number, now: number): Promise<boolean> {
    const { changes } = db()
      .query(`UPDATE jobs SET run_at = ?, attempts = 0, error = NULL, failed_at = NULL
              WHERE id = ? AND failed_at IS NOT NULL`)
      .run(now, id)
    return changes > 0
  }

  async counts(now: number): Promise<{ waiting: number; running: number; failed: number }> {
    const row = db()
      .query<{ waiting: number; running: number; failed: number }, [number]>(
        `SELECT COUNT(failed_at) AS failed, COUNT(*) FILTER (WHERE running = 1 AND run_at > ?1) AS running,
                COUNT(*) FILTER (WHERE failed_at IS NULL AND NOT (running = 1 AND run_at > ?1)) AS waiting
         FROM jobs`,
      )
      .get(now)
    return row ?? { waiting: 0, running: 0, failed: 0 }
  }
}
