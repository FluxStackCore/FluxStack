// O que roda depois, num timer, não pode enxergar o login de quem calhou de estar usando o site.
// Relógio de verdade: o falso do Vitest roda os timers no contexto do teste e esconderia o erro.
import { beforeEach, expect, it, vi } from 'vitest'
import { currentRequest, openAction } from '@core/plugins/built-in/rsc/action-context'
import { PAGE_CACHE_PREFIX, MemoryPageStore } from '@core/plugins/built-in/rsc/cache'
import { PageCacheRegistry } from '@core/plugins/built-in/rsc/revalidate'
import { after, afterTasks } from '@core/server/after'
import { JobRunner } from '@core/server/jobs/runner'
import { MemoryJobStore } from '@core/server/jobs/store'
import { closeScope, currentScope, newScope, runInScope } from '@core/utils/request-scope'

/** Roda como numa Server Action de `name`. */
const as = <T>(name: string, run: () => T): T =>
  openAction(new Request('http://localhost/', { headers: { cookie: `quem=${name}` } }), '').run(run)
const who = () => {
  try {
    return currentRequest().cookies.get('quem')
  } catch {
    return 'ninguém'
  }
}
let seen: unknown[] = []
beforeEach(() => void (seen = []))
const count = (length: number) => vi.waitFor(() => expect(seen).toHaveLength(length), 3000)

it('tarefa adiada, repetida, que tenta de novo ou reenviada: sem o login de ninguém', async () => {
  const runner = new JobRunner({ concurrency: 1, retrySeconds: 0.05 })
  const store = new MemoryJobStore()
  // O cron vence já, em vez de no próximo minuto.
  const schedule = store.schedule.bind(store)
  store.schedule = (name, cron) => schedule(name, cron, Date.now())
  runner.use(store)
  const job = runner.define({
    name: 'aviso',
    attempts: 2,
    run: (text: string) => {
      seen.push([text, who()])
      if (text === 'falha') throw new Error('x')
    },
  })
  as('ana', () => runner.start())
  await as('ana', () => job.enqueue('adiada', { delay: 0.1 }))
  await as('beto', () => job.enqueue('já'))
  await count(2)
  await as('beto', () => job.enqueue('falha'))
  await count(4)
  await vi.waitFor(async () => expect(await runner.failed()).toHaveLength(1))
  const [failure] = await runner.failed()
  await as('beto', () => runner.retry(failure!.id))
  await count(6)
  as('beto', () => runner.define({ name: 'cron', every: '* * * * *', run: () => void seen.push(['cron', who()]) }))
  await count(7)
  await runner.stop(0)
  const texts = ['já', 'adiada', 'falha', 'falha', 'falha', 'falha', 'cron']
  expect(seen.sort()).toEqual(texts.map((text) => [text, 'ninguém']).sort())
})

it('after() continua com quem o chamou, mesmo com outra pessoa no meio', async () => {
  const scopes = ['ana', 'beto'].map((name) => {
    const scope = newScope(name)
    runInScope(scope, () => as(name, () => after(() => void seen.push([name, who(), currentScope()?.id]))))
    return scope
  })
  for (const scope of scopes.reverse()) closeScope(scope)
  await afterTasks()
  expect(seen).toEqual([
    ['beto', 'beto', 'beto'],
    ['ana', 'ana', 'ana'],
  ])
})

it('página remontada em segundo plano: sem o pedido de quem mudou o dado', async () => {
  const registry = new PageCacheRegistry()
  const store = new MemoryPageStore()
  registry.configure({ store: () => store, rebuild: async () => void seen.push([who(), currentScope()?.id]) })
  runInScope(newScope('pedido-da-ana'), () => as('ana', () => registry.schedule([`${PAGE_CACHE_PREFIX}html:/blog`])))
  await registry.idle()
  expect(seen).toEqual([['ninguém', undefined]])
})

it('tarefa que vence enquanto o servidor olha a fila roda já, e não 5 s depois', async () => {
  const runner = new JobRunner({ concurrency: 1, retrySeconds: 0.05 })
  const store = new MemoryJobStore()
  // Não estava vencida ao procurar o que rodar, e está ao calcular quanto dormir.
  const nextAt = store.nextAt.bind(store)
  store.nextAt = async (names) => {
    const next = await nextAt(names)
    // Só a que está para vencer: a que já roda aparece aqui com a hora em que a entrega dela acaba.
    while (next !== null && next - Date.now() < 1000 && Date.now() < next);
    return next
  }
  runner.use(store)
  const job = runner.define({ name: 'aviso', run: () => void seen.push('rodou') })
  runner.start()
  await job.enqueue(undefined, { delay: 0.05 })
  await vi.waitFor(() => expect(seen).toEqual(['rodou']), 1000)
  await runner.stop(0)
})
