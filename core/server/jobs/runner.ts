/** Pega as tarefas da fila e as executa neste processo. */
import { describeError } from '../../utils/describe-error'
import { closeScope, newScope, outsideRequests, runInScope } from '../../utils/request-scope'
import { serverLog } from '../../utils/server-log'
import { reportError } from '../monitoring/errors'
import { metrics } from '../monitoring/metrics'
import { nextRun } from './cron'
import { MemoryJobStore, type ClaimedJob, type FailedJob, type JobStore } from './store'

export interface JobContext {
  /** 1 na primeira vez. */
  attempt: number
  /** Avisa que o prazo da tarefa venceu ou que o servidor vai desligar: passe-o ao `fetch`. */
  signal: AbortSignal
}

export interface JobOptions<Payload> {
  /** Único. É ele que fica guardado: mudar o nome deixa para trás o que está na fila. */
  name: string
  /** Pode rodar mais de uma vez para o mesmo envio (queda no meio, nova tentativa): repetir não pode fazer mal. */
  run: (payload: Payload, context: JobContext) => unknown
  /** Vezes que tenta antes de desistir. Padrão 5, com espera de 10 s, 40 s, 2 min 40 s e 10 min 40 s. */
  attempts?: number
  /** Uma execução de cada vez. */
  single?: boolean
  /** Repete sozinha: cron, na hora do servidor. `'0 3 * * *'` é todo dia às 3h. */
  every?: string
  /** Segundos até ser dada como presa. Padrão 600; até 2.147.483 (24 dias). */
  timeout?: number
}

export interface EnqueueOptions {
  /** Segundos a esperar. */
  delay?: number
  /** Ou a hora certa. */
  at?: Date
}

export interface Job<Payload> {
  readonly name: string
  /** Guarda a tarefa e devolve o id. O conteúdo vira JSON: mande ids, não objetos inteiros nem senhas. */
  enqueue(
    ...args: [Payload] extends [undefined]
      ? [payload?: undefined, options?: EnqueueOptions]
      : [payload: Payload, options?: EnqueueOptions]
  ): Promise<number>
}

interface Definition {
  run: (payload: unknown, context: JobContext) => unknown
  attempts: number
  single: boolean
  every: string | undefined
  timeout: number
}

interface Running {
  job: ClaimedJob
  controller: AbortController
  done: Promise<void>
}

/** Quanto vale a entrega de uma tarefa sem ser renovada: é o tempo para ela voltar depois de uma queda. */
const LEASE_MS = 30_000
/** Olha a fila ao menos assim: outro processo pode ter posto algo nela. */
const MAX_SLEEP_MS = 60_000
/** Há tarefa vencida que não se pode pegar (`single` rodando em outro processo) ou o banco falhou. */
const RETRY_SLEEP_MS = 5000
/** O máximo do setTimeout: acima dele, dispararia na hora. */
const MAX_TIMEOUT_S = 2_147_483
const MAX_RETRY_WAIT_S = 3600
/** Depois do aviso do desligamento, quanto espera antes de devolver a tarefa à fila. */
const LAST_CALL_MS = 500

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))

export class JobRunner {
  private readonly definitions = new Map<string, Definition>()
  private readonly running = new Map<number, Running>()
  private store: JobStore = new MemoryJobStore()
  private state: 'off' | 'on' | 'stopping' = 'off'
  private timer: ReturnType<typeof setTimeout> | undefined
  private renewal: ReturnType<typeof setInterval> | undefined
  private filling = false
  /** A olhada na fila em andamento. */
  private looking: Promise<void> = Promise.resolve()
  private again = false
  private warned = false
  /** Guardadas na memória sem um servidor para rodá-las: num script, somem quando ele termina. */
  private stranded: string[] = []

  constructor(private readonly options: { concurrency: number; retrySeconds: number }) {}

  /** Onde guardar. Com o servidor ligado não troca: a cópia das páginas carrega o mesmo arquivo de novo. */
  use(store: JobStore): void {
    if (this.state === 'on' && this.store.durable) return
    this.store = store
  }

  /** A primeira definição de um nome vale: páginas e Server Actions carregam uma segunda cópia do mesmo arquivo. */
  define<Payload = undefined>(options: JobOptions<Payload>): Job<Payload> {
    const { name, run, attempts = 5, single = false, every, timeout = 600 } = options
    if (!name) throw new Error('defineJob: falta o nome')
    if (every !== undefined) nextRun(every, new Date())
    if (!(timeout > 0 && timeout <= MAX_TIMEOUT_S)) {
      throw new Error(
        `defineJob ${name}: \`timeout\` vai até ${MAX_TIMEOUT_S} segundos (24 dias), e recebeu ${timeout}`,
      )
    }
    if (!this.definitions.has(name)) {
      this.definitions.set(name, { run: run as Definition['run'], attempts, single, every, timeout })
      if (this.state === 'on') void this.schedule(name)
    }
    return {
      name,
      enqueue: async (payload?: unknown, { delay = 0, at }: EnqueueOptions = {}) => {
        const runAt = at?.getTime() ?? Date.now() + delay * 1000
        // No banco ela viraria uma tarefa sem hora, que nunca roda e não aparece entre as que falharam.
        if (!Number.isFinite(runAt)) throw new Error(`Tarefa ${name}: \`at\` ou \`delay\` inválido`)
        this.warnVolatile(name)
        this.watchStranded(name)
        // Até o `add` sem nenhum `await`: dentro de uma transação do SQLite, a tarefa entra junto com os dados.
        const id = await this.store.add(name, JSON.stringify(payload ?? null), runAt)
        // Só agora: num banco em rede, quem olhasse a fila antes de a gravação chegar dormiria até a próxima volta.
        this.wake()
        return id
      },
    }
  }

  start(): void {
    if (this.state === 'on') return
    this.state = 'on'
    this.stranded = []
    if (this.definitions.size === 0) return
    for (const name of this.definitions.keys()) void this.schedule(name)
  }

  /** Não começa mais nenhuma e espera as que estão rodando. Vencido o prazo, avisa e devolve à fila. */
  async stop(waitMs: number): Promise<void> {
    if (this.state !== 'on') return
    this.state = 'stopping'
    clearTimeout(this.timer)
    const all = () => Promise.all([...this.running.values()].map(({ done }) => done))
    // Num banco em rede, uma tarefa pode estar sendo entregue agora: quem a recebe a devolve (ver `fill`).
    await Promise.race([this.looking.then(all), sleep(waitMs)])
    if (this.running.size > 0) {
      for (const { controller } of this.running.values()) controller.abort(new Error('O servidor está desligando'))
      await Promise.race([all(), sleep(LAST_CALL_MS)])
      for (const { job } of this.running.values()) await this.giveBack(job)
    }
    clearInterval(this.renewal)
    if (!this.store.durable) {
      const { waiting } = await this.store.counts(Date.now())
      if (waiting > 0) serverLog.warn(`${waiting} tarefa(s) na memória se perderam no desligamento`)
    }
    this.state = 'off'
  }

  /** Devolve à fila sem contar a vez. Com o banco fora do ar, ela volta sozinha; o resto do desligamento continua. */
  private async giveBack(job: ClaimedJob): Promise<void> {
    await this.store
      .release(job, Date.now(), job.attempts - 1)
      .catch((error) => reportError(error, { source: 'job', name: job.name }))
  }

  private isOn(): boolean {
    return this.state === 'on'
  }

  failed(limit = 100): Promise<FailedJob[]> {
    return this.store.failed(limit)
  }

  /** Manda de novo uma que falhou, com todas as tentativas. `false` se ela não está na lista. */
  async retry(id: number): Promise<boolean> {
    const found = await this.store.retry(id, Date.now())
    this.wake()
    return found
  }

  counts() {
    return this.store.counts(Date.now())
  }

  /** Na primeira tarefa, e não ao ligar: o framework traz as dele, e nem todo site as usa. */
  private warnVolatile(name: string): void {
    if (this.store.durable || this.warned || this.state !== 'on') return
    this.warned = true
    serverLog.warn(
      `Tarefa ${name} guardada só na memória: as que estiverem na fila se perdem quando o servidor reinicia. Para guardar no SQLite: jobs.use(new SqliteJobStore()).`,
    )
  }

  private watchStranded(name: string): void {
    if (this.store.durable || this.state !== 'off' || process.env.NODE_ENV === 'test') return
    if (this.stranded.push(name) > 1) return
    process.once('exit', () => {
      const count = this.stranded.length
      if (count === 0) return
      process.exitCode ||= 1
      serverLog.error(
        `${count} tarefa(s) não vão rodar (${[...new Set(this.stranded)].join(', ')}): este processo terminou, e a fila dele era a da memória. ` +
          'Guarde as tarefas no banco em app/server/background.ts: jobs.use(new SqliteJobStore()).',
      )
    })
  }

  private async schedule(name: string): Promise<void> {
    const every = this.definitions.get(name)?.every ?? null
    try {
      await this.store.schedule(name, every, every === null ? 0 : nextRun(every, new Date()).getTime())
    } catch (error) {
      reportError(error, { source: 'job', name })
    }
    this.wake()
  }

  /** Olha a fila logo, mas fora do código que chamou: a transação dele precisa terminar. */
  private wake(): void {
    if (this.filling) this.again = true
    else this.sleepFor(0)
  }

  private sleepFor(ms: number): void {
    clearTimeout(this.timer)
    if (this.state !== 'on') return
    this.timer = setTimeout(
      () => void outsideRequests(() => (this.looking = this.fill())),
      Math.min(Math.max(ms, 0), MAX_SLEEP_MS),
    )
    this.timer.unref?.()
  }

  /** Começa o que já pode começar e dorme até a hora da próxima. */
  private async fill(): Promise<void> {
    if (this.filling) return
    this.filling = true
    let wait = RETRY_SLEEP_MS
    try {
      do {
        this.again = false
        // Se o processo ficou travado, as entregas em andamento venceram: renova antes de olhar a fila.
        await this.renew()
        let looked = Date.now()
        while (this.isOn() && this.running.size < this.options.concurrency) {
          looked = Date.now()
          const job = await this.claim(looked)
          if (!job) break
          // O desligamento começou enquanto o banco respondia.
          if (!this.isOn()) {
            await this.giveBack(job)
            break
          }
          this.launch(job)
        }
        const next = await this.store.nextAt([...this.definitions.keys()])
        // Já vencida ao olhar, e ninguém a pegou: não pode rodar agora. Vencida só depois disso, roda já.
        if (next === null) wait = MAX_SLEEP_MS
        else wait = next <= looked ? RETRY_SLEEP_MS : next - Date.now()
      } while (this.again)
    } catch (error) {
      reportError(error, { source: 'job' })
    }
    this.filling = false
    // Cheio: quem terminar acorda a fila.
    if (this.running.size < this.options.concurrency) this.sleepFor(wait)
  }

  private claim(now: number): Promise<ClaimedJob | null> {
    const names = [...this.definitions.keys()]
    const singles = names.filter((name) => this.definitions.get(name)?.single)
    return this.store.claim({ names, singles, now, until: now + LEASE_MS })
  }

  private async renew(): Promise<void> {
    if (this.running.size > 0) await this.store.renew([...this.running.keys()], Date.now() + LEASE_MS)
  }

  private launch(job: ClaimedJob): void {
    const controller = new AbortController()
    const done = this.execute(job, controller)
      .catch((error) => reportError(error, { source: 'job', name: job.name }))
      .finally(() => {
        this.running.delete(job.id)
        if (this.running.size === 0) {
          clearInterval(this.renewal)
          this.renewal = undefined
        }
        this.wake()
      })
    this.running.set(job.id, { job, controller, done })
    this.renewal ??= setInterval(() => {
      this.renew().catch((error) => reportError(error, { source: 'job' }))
    }, LEASE_MS / 3)
  }

  private async execute(job: ClaimedJob, controller: AbortController): Promise<void> {
    const definition = this.definitions.get(job.name)!
    const scope = newScope()
    scope.route = job.name
    const { signal } = controller
    let timer: ReturnType<typeof setTimeout> | undefined
    const late = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        const error = new Error(`Passou de ${definition.timeout} s`)
        reject(error)
        controller.abort(error)
      }, definition.timeout * 1000)
    })
    try {
      // A última tentativa nem chegou a terminar: a tarefa pode ser o que derruba o servidor.
      if (job.attempts > definition.attempts) throw new Error('O servidor caiu no meio de todas as tentativas')
      const run = async () => definition.run(JSON.parse(job.payload) ?? undefined, { attempt: job.attempts, signal })
      await Promise.race([runInScope(scope, run), late])
      this.measure(job, 'ok', scope.startedAt)
      if (definition.every === undefined || job.cron === null) await this.store.finish(job)
      else await this.repeat(job, definition.every)
    } catch (error) {
      if (this.state === 'stopping' && signal.aborted) return await this.giveBack(job)
      this.measure(job, 'error', scope.startedAt)
      await runInScope(scope, () => this.failure(job, definition, error))
    } finally {
      clearTimeout(timer)
      closeScope(scope)
    }
  }

  private async failure(job: ClaimedJob, { attempts, every }: Definition, error: unknown): Promise<void> {
    const message = error instanceof Error ? error.message : String(error)
    if (job.attempts < attempts) {
      const wait = Math.min(this.options.retrySeconds * 4 ** (job.attempts - 1), MAX_RETRY_WAIT_S)
      serverLog.warn(
        `Tarefa ${job.name} falhou (${job.attempts} de ${attempts}), nova tentativa em ${wait} s: ${describeError(error)}`,
      )
      return this.store.release(job, Date.now() + wait * 1000, job.attempts)
    }
    reportError(error, { source: 'job', name: job.name })
    await this.store.fail(job, message, Date.now())
    if (every !== undefined && job.cron !== null) await this.repeat(job, every)
  }

  /** O horário que passou enquanto ela rodava não acumula. */
  private repeat(job: ClaimedJob, every: string): Promise<void> {
    return this.store.release(job, nextRun(every, new Date()).getTime(), 0)
  }

  private measure({ name }: ClaimedJob, result: 'ok' | 'error', startedAt: number): void {
    metrics.record('job', { job: name }, result, performance.now() - startedAt)
  }
}
