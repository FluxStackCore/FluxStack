/** Onde as tarefas esperam a vez. */

/** Uma tarefa entregue para rodar. */
export interface ClaimedJob {
  id: number
  name: string
  /** JSON do que foi passado ao `enqueue`. */
  payload: string
  /** Já conta esta vez. */
  attempts: number
  /** Só nas que se repetem. */
  cron: string | null
}

/** Sem o conteúdo da tarefa, que pode ter dado pessoal. */
export interface FailedJob {
  id: number
  name: string
  attempts: number
  error: string
  failedAt: number
}

export interface JobClaim {
  /** As tarefas que este servidor conhece. */
  names: string[]
  /** As que rodam uma de cada vez. */
  singles: string[]
  now: number
  /** Até quando ela é de quem pegou. Vencido sem `renew` (o servidor caiu), volta para a fila. */
  until: number
}

/** Horas em ms. Os métodos que recebem um `ClaimedJob` não fazem nada se ele já foi entregue a outro. */
export interface JobStore {
  /** `false`: tudo se perde ao reiniciar. */
  readonly durable: boolean
  add(name: string, payload: string, runAt: number): Promise<number>
  /** Deixa uma só entrada desta repetição; a hora marcada só muda se o cron mudou. `null` acaba com ela. */
  schedule(name: string, cron: string | null, runAt: number): Promise<void>
  claim(claim: JobClaim): Promise<ClaimedJob | null>
  renew(ids: number[], until: number): Promise<void>
  /** A hora da próxima, para o servidor dormir até lá. */
  nextAt(names: string[]): Promise<number | null>
  /** Deu certo: sai da fila. */
  finish(job: ClaimedJob): Promise<void>
  /** Volta para a fila: nova tentativa, próxima repetição ou desligamento. */
  release(job: ClaimedJob, runAt: number, attempts: number): Promise<void>
  /** Desistiu dela: vai para a lista das que falharam. */
  fail(job: ClaimedJob, error: string, now: number): Promise<void>
  /** As mais recentes primeiro. */
  failed(limit: number): Promise<FailedJob[]>
  retry(id: number, now: number): Promise<boolean>
  counts(now: number): Promise<{ waiting: number; running: number; failed: number }>
}

/** Falhas guardadas; as mais antigas saem. */
export const MAX_FAILED = 1000

interface MemoryJob extends ClaimedJob {
  /** Hora de rodar; enquanto roda, até quando vale a entrega. */
  runAt: number
  running: boolean
}

/** Padrão: na memória do processo. */
export class MemoryJobStore implements JobStore {
  readonly durable = false
  private lastId = 0
  private readonly jobs = new Map<number, MemoryJob>()
  private failures: Array<FailedJob & { payload: string }> = []

  async add(name: string, payload: string, runAt: number, cron: string | null = null) {
    const id = ++this.lastId
    this.jobs.set(id, { id, name, payload, attempts: 0, cron, runAt, running: false })
    return id
  }

  async schedule(name: string, cron: string | null, runAt: number) {
    const current = [...this.jobs.values()].find((job) => job.name === name && job.cron !== null)
    if (current?.cron === cron) return
    if (current) this.jobs.delete(current.id)
    if (cron !== null) await this.add(name, 'null', runAt, cron)
  }

  async claim({ names, singles, now, until }: JobClaim): Promise<ClaimedJob | null> {
    const busy = new Set(
      [...this.jobs.values()].filter((job) => job.running && job.runAt > now).map(({ name }) => name),
    )
    let next: MemoryJob | undefined
    for (const job of this.jobs.values()) {
      if (job.runAt > now || !names.includes(job.name) || (singles.includes(job.name) && busy.has(job.name))) continue
      if (!next || job.runAt < next.runAt) next = job
    }
    if (!next) return null
    next.running = true
    next.runAt = until
    next.attempts++
    const { id, name, payload, attempts, cron } = next
    return { id, name, payload, attempts, cron }
  }

  async renew(ids: number[], until: number) {
    for (const id of ids) {
      const job = this.jobs.get(id)
      if (job?.running) job.runAt = until
    }
  }

  async nextAt(names: string[]) {
    let next = Infinity
    for (const job of this.jobs.values()) if (names.includes(job.name)) next = Math.min(next, job.runAt)
    return next === Infinity ? null : next
  }

  async finish(job: ClaimedJob) {
    if (this.owned(job)) this.jobs.delete(job.id)
  }

  async release(job: ClaimedJob, runAt: number, attempts: number) {
    const current = this.owned(job)
    if (current) Object.assign(current, { running: false, runAt, attempts })
  }

  async fail(job: ClaimedJob, error: string, now: number) {
    if (!this.owned(job)) return
    if (job.cron === null) this.jobs.delete(job.id)
    const { name, attempts, payload } = job
    const id = job.cron === null ? job.id : ++this.lastId
    this.failures = [{ id, name, attempts, error, failedAt: now, payload }, ...this.failures].slice(0, MAX_FAILED)
  }

  async failed(limit: number): Promise<FailedJob[]> {
    return this.failures.slice(0, limit).map(({ payload: _, ...job }) => job)
  }

  async retry(id: number, now: number) {
    const job = this.failures.find((failure) => failure.id === id)
    if (!job) return false
    this.failures = this.failures.filter((failure) => failure !== job)
    await this.add(job.name, job.payload, now)
    return true
  }

  async counts(now: number) {
    const running = [...this.jobs.values()].filter((job) => job.running && job.runAt > now).length
    return { waiting: this.jobs.size - running, running, failed: this.failures.length }
  }

  private owned(job: ClaimedJob): MemoryJob | undefined {
    const current = this.jobs.get(job.id)
    return current?.running && current.attempts === job.attempts ? current : undefined
  }
}
