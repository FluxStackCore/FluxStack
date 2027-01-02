import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { defineJob } from '@core/server/jobs'
import { JobRunner } from '@core/server/jobs/runner'
import { MemoryJobStore } from '@core/server/jobs/store'
import { onError } from '@core/server/monitoring/errors'

let store: MemoryJobStore
let runner: JobRunner
const options = { concurrency: 3, retrySeconds: 10 }

beforeEach(() => {
  vi.useFakeTimers({ now: new Date('2026-05-10T10:00:00') })
  store = new MemoryJobStore()
  runner = new JobRunner(options)
  runner.use(store)
})
afterEach(async () => {
  vi.useRealTimers()
})
/** Deixa rodar o que já venceu, sem passar o tempo. */
const settle = () => vi.advanceTimersByTimeAsync(1)

describe('fila de tarefas', () => {
  it('roda com o conteúdo enviado e some da fila', async () => {
    const seen: unknown[] = []
    const mail = runner.define({ name: 'mail', run: ({ to }: { to: string }) => void seen.push(to) })
    runner.start()
    await mail.enqueue({ to: 'ana' })
    await settle()
    expect(seen).toEqual(['ana'])
    expect(await store.counts(Date.now())).toEqual({ waiting: 0, running: 0, failed: 0 })
  })

  it('num banco em rede, a tarefa começa assim que a gravação chega', async () => {
    const add = store.add.bind(store)
    vi.spyOn(store, 'add').mockImplementation(async (...args) => {
      await new Promise((resolve) => setTimeout(resolve, 50))
      return add(...args)
    })
    const run = vi.fn()
    const mail = runner.define({ name: 'mail', run })
    runner.start()
    await settle()
    void mail.enqueue()
    await vi.advanceTimersByTimeAsync(60)
    expect(run).toHaveBeenCalledOnce()
  })

  it('o que entrou antes de ligar roda ao ligar', async () => {
    const run = vi.fn()
    await runner.define({ name: 'cedo', run }).enqueue()
    await settle()
    expect(run).not.toHaveBeenCalled()
    runner.start()
    await settle()
    expect(run).toHaveBeenCalledOnce()
  })

  it('agendada só roda na hora', async () => {
    const run = vi.fn()
    const job = runner.define({ name: 'depois', run })
    runner.start()
    await job.enqueue(undefined, { delay: 300 })
    await job.enqueue(undefined, { at: new Date(Date.now() + 600_000) })
    await vi.advanceTimersByTimeAsync(299_000)
    expect(run).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(2000)
    expect(run).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(300_000)
    expect(run).toHaveBeenCalledTimes(2)
  })

  it('hora inválida é erro na hora de enfileirar', async () => {
    const job = runner.define({ name: 'lembrete', run: () => {} })
    const wrong = [{ at: new Date('31/12/2026') }, { delay: Number.NaN }, { delay: Infinity }]
    for (const options of wrong) await expect(job.enqueue(undefined, options)).rejects.toThrow('lembrete')
    expect(await store.counts(Date.now())).toMatchObject({ waiting: 0 })
  })

  it('falhou: tenta de novo com espera crescente; no fim avisa o onError e fica na lista das que falharam', async () => {
    const times: number[] = []
    const errors: unknown[] = []
    const off = onError((error, info) => void errors.push([(error as Error).message, info.source, info.name]))
    const began = Date.now()
    const job = runner.define({
      name: 'instavel',
      attempts: 3,
      run: (_: { senha: string }, { attempt }) => {
        times.push(Math.round((Date.now() - began) / 1000))
        throw new Error(`falha ${attempt}`)
      },
    })
    runner.start()
    await job.enqueue({ senha: 'x' })
    await vi.advanceTimersByTimeAsync(3_600_000)
    off()
    expect(times).toEqual([0, 10, 50]) // +10 s, +40 s
    expect(errors).toEqual([['falha 3', 'job', 'instavel']])
    const [failed] = await runner.failed()
    expect(failed).toMatchObject({ name: 'instavel', attempts: 3, error: 'falha 3' })
    expect(JSON.stringify(failed)).not.toContain('senha')
  })

  it('a que falhou pode ser mandada de novo', async () => {
    let broken = true
    const job = runner.define({
      name: 'volta',
      attempts: 1,
      run: () => {
        if (broken) throw new Error('fora do ar')
      },
    })
    runner.start()
    await job.enqueue()
    await settle()
    const [failed] = await runner.failed()
    broken = false
    expect(await runner.retry(failed!.id)).toBe(true)
    expect(await runner.retry(999)).toBe(false)
    await settle()
    expect(await runner.failed()).toEqual([])
  })

  it('single: uma por vez; as outras tarefas não esperam por ela', async () => {
    let now = 0
    let max = 0
    const other = vi.fn()
    const one = runner.define({
      name: 'uma',
      single: true,
      run: async () => {
        max = Math.max(max, ++now)
        await new Promise((resolve) => setTimeout(resolve, 1000))
        now--
      },
    })
    const free = runner.define({ name: 'livre', run: other })
    runner.start()
    for (let i = 0; i < 3; i++) await one.enqueue()
    await free.enqueue()
    await vi.advanceTimersByTimeAsync(500)
    expect(other).toHaveBeenCalledOnce()
    await vi.advanceTimersByTimeAsync(10_000)
    expect(max).toBe(1)
    expect((await store.counts(Date.now())).waiting).toBe(0)
  })

  it('respeita o limite de tarefas ao mesmo tempo', async () => {
    let now = 0
    let max = 0
    const job = runner.define({
      name: 'muitas',
      run: async () => {
        max = Math.max(max, ++now)
        await new Promise((resolve) => setTimeout(resolve, 100))
        now--
      },
    })
    runner.start()
    for (let i = 0; i < 10; i++) await job.enqueue()
    await vi.advanceTimersByTimeAsync(2000)
    expect(max).toBe(3)
    expect((await store.counts(Date.now())).waiting).toBe(0)
  })

  it('repete no horário, não acumula e continua depois de falhar', async () => {
    let runs = 0
    runner.define({
      name: 'hora-em-hora',
      every: '0 * * * *',
      attempts: 1,
      run: () => {
        runs++
        throw new Error('falhou')
      },
    })
    runner.start()
    runner.start()
    await vi.advanceTimersByTimeAsync(3 * 3_600_000)
    expect(runs).toBe(3)
    expect(await runner.failed()).toHaveLength(3)
  })

  it('passou do tempo: avisa pelo signal e conta como falha', async () => {
    let aborted = false
    const job = runner.define({
      name: 'presa',
      attempts: 1,
      timeout: 5,
      run: (_: undefined, { signal }) =>
        new Promise(() => signal.addEventListener('abort', () => void (aborted = true))),
    })
    runner.start()
    await job.enqueue(undefined)
    await vi.advanceTimersByTimeAsync(6000)
    expect(aborted).toBe(true)
    expect((await runner.failed())[0]?.error).toContain('5 s')
  })

  it('tarefa longa não é entregue a outro servidor enquanto roda neste', async () => {
    const run = vi.fn(() => new Promise((resolve) => setTimeout(resolve, 120_000)))
    // Com todas as vagas ocupadas, ninguém mais olha a fila: só a renovação periódica segura a entrega.
    const full = new JobRunner({ ...options, concurrency: 1 })
    const other = new JobRunner(options)
    for (const server of [full, other]) server.use(store)
    const job = full.define({ name: 'longa', run })
    other.define({ name: 'longa', run })
    full.start()
    await job.enqueue()
    await settle()
    other.start()
    await vi.advanceTimersByTimeAsync(130_000)
    expect(run).toHaveBeenCalledOnce()
    expect(await store.counts(Date.now())).toEqual({ waiting: 0, running: 0, failed: 0 })
  })

  it('parada: espera a que está no meio e não começa outra', async () => {
    const done: string[] = []
    const job = runner.define({
      name: 'lenta',
      single: true,
      run: async (n: string) => {
        await new Promise((resolve) => setTimeout(resolve, 1000))
        done.push(n)
      },
    })
    runner.start()
    await job.enqueue('a')
    await job.enqueue('b')
    await settle()
    const stopped = runner.stop(5000)
    await vi.advanceTimersByTimeAsync(3000)
    await stopped
    expect(done).toEqual(['a'])
    expect((await store.counts(Date.now())).waiting).toBe(1)
  })

  it('parada que venceu o prazo: devolve a tarefa à fila, sem contar a tentativa', async () => {
    const job = runner.define({ name: 'eterna', run: () => new Promise(() => {}) })
    runner.start()
    await job.enqueue()
    await settle()
    const stopped = runner.stop(1000)
    await vi.advanceTimersByTimeAsync(2000)
    await stopped
    expect(await store.claim({ names: ['eterna'], singles: [], now: Date.now(), until: Date.now() + 1 })).toMatchObject(
      {
        attempts: 1,
      },
    )
  })

  // Num banco em rede. Com uma tentativa só, ela ia para a lista das que falharam sem nunca ter rodado.
  it('parada no meio de uma entrega: a tarefa volta para a fila, sem rodar nem contar a tentativa', async () => {
    const claim = store.claim.bind(store)
    vi.spyOn(store, 'claim').mockImplementation(async (request) => {
      const job = await claim(request)
      await new Promise((resolve) => setTimeout(resolve, 50))
      return job
    })
    const run = vi.fn()
    const job = runner.define({ name: 'cobrar', attempts: 1, run })
    runner.start()
    await job.enqueue()
    await settle()
    const stopped = runner.stop(1000)
    await vi.advanceTimersByTimeAsync(60)
    await stopped
    expect(run).not.toHaveBeenCalled()
    expect(await claim({ names: ['cobrar'], singles: [], now: Date.now(), until: Date.now() + 1 })).toMatchObject({
      attempts: 1,
    })
  })

  it('parada com o banco fora do ar: avisa e termina', async () => {
    Object.assign(store, { durable: true })
    const down = async () => {
      throw new Error('banco fora do ar')
    }
    const seen = vi.fn()
    const off = onError(seen)
    const job = runner.define({ name: 'eterna', run: () => new Promise(() => {}) })
    runner.start()
    await job.enqueue()
    await settle()
    vi.spyOn(store, 'release').mockImplementation(down)
    vi.spyOn(store, 'counts').mockImplementation(down)
    const stopped = runner.stop(1000)
    await vi.advanceTimersByTimeAsync(2000)
    await stopped
    off()
    expect(seen).toHaveBeenCalledOnce()
  })

  it('ocioso não fica consultando a fila', async () => {
    const claim = vi.spyOn(store, 'claim')
    runner.define({ name: 'nada', run: () => {} })
    runner.start()
    await vi.advanceTimersByTimeAsync(600_000)
    expect(claim.mock.calls.length).toBeLessThanOrEqual(12)
  })

  it('nome repetido e cron errado são recusados ao definir', () => {
    defineJob({ name: 'a', run: () => {} })
    expect(() => defineJob({ name: 'a', run: () => {} })).toThrow(/duas tarefas/)
    expect(() => runner.define({ name: 'b', every: 'todo dia', run: () => {} })).toThrow(/cron/)
    expect(() => runner.define({ name: '', run: () => {} })).toThrow(/nome/)
    // Acima disto o temporizador dispara na hora, e a tarefa falharia assim que começasse.
    for (const timeout of [2_147_484, Number.POSITIVE_INFINITY, Number.NaN, 0]) {
      expect(() => runner.define({ name: 'longa', timeout, run: () => {} })).toThrow('longa: `timeout` vai até 2147483')
    }
    expect(() => runner.define({ name: 'longa', timeout: 2_147_483, run: () => {} })).not.toThrow()
  })
})
