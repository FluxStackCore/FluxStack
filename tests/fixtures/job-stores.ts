// A mesma história nas duas filas (memória e SQLite). Rodado no Bun por tests/integration/background/job-stores.test.ts.
import { MAX_FAILED, MemoryJobStore, type JobStore } from '@core/server/jobs'
import { db } from '@server/db'
import { SqliteJobStore } from '@server/db/jobs'

async function story(store: JobStore) {
  const log: Record<string, unknown> = {}
  const claim = (now: number, singles: string[] = []) =>
    store.claim({ names: ['a', 'b', 'c'], singles, now, until: now + 30 })

  await store.add('desconhecida', '1', 0)
  log.desconhecida = [await claim(100), await store.nextAt(['a']), (await store.counts(100)).waiting]

  await store.add('a', '{"n":1}', 100)
  await store.add('a', '{"n":2}', 50)
  log.proxima = [await store.nextAt(['a', 'b']), await claim(49)]
  const second = (await claim(100))!
  log.maisAntigaPrimeiro = [second.payload, second.attempts, second.cron]
  log.single = await claim(100, ['a'])
  const first = (await claim(100))!
  log.contagem = await store.counts(100)

  await store.finish(second)
  log.renovada = [await store.renew([first.id], 200), await claim(150), await store.nextAt(['a'])]
  const again = (await claim(201, ['a']))!
  log.quedaVolta = [again.id === first.id, again.attempts]
  await store.finish(first) // quem perdeu a entrega não mexe mais nela
  await store.fail(first, 'tarde demais', 210)
  log.entregaVencida = await store.counts(210)
  await store.release(again, 300, again.attempts)
  log.devolvida = [await claim(299), (await claim(300))?.attempts]
  const last = (await claim(400))!
  await store.fail(last, 'quebrou', 410)
  const failed = await store.failed(10)
  log.falhou = [failed.map(({ id: _, ...job }) => job), await store.nextAt(['a']), await claim(9999)]
  log.denovo = [await store.retry(failed[0]!.id, 500), await store.retry(12345, 500), await store.failed(10)]
  const retried = (await claim(500))!
  log.denovoZera = [retried.payload, retried.attempts]
  await store.finish(retried)

  await store.schedule('b', '0 * * * *', 1000)
  await store.schedule('b', '0 * * * *', 5000)
  log.mesmaRepeticao = await store.nextAt(['b'])
  await store.schedule('b', '5 * * * *', 2000)
  const cron = (await claim(2000))!
  log.repeticao = [await store.nextAt(['b']), cron.payload, cron.cron]
  await store.fail(cron, 'x', 2001)
  await store.release(cron, 3000, 0)
  log.repeticaoContinua = [await store.nextAt(['b']), (await store.failed(10)).length]
  await store.schedule('b', null, 0)
  log.repeticaoSaiu = await store.nextAt(['b'])

  for (let i = 0; i < MAX_FAILED + 5; i++) {
    await store.add('c', String(i), 0)
    await store.fail((await claim(5000))!, `erro ${i}`, 5000 + i)
  }
  log.limite = [(await store.counts(9000)).failed, (await store.failed(1))[0]?.error]
  return log
}

const memory = await story(new MemoryJobStore())
const sqlite = await story(new SqliteJobStore())

const store = new SqliteJobStore()
const before = (await store.counts(0)).waiting
let id: Promise<number> | undefined
try {
  db().transaction(() => {
    id = store.add('a', 'null', 0)
    throw new Error('desfaz')
  })()
} catch {}
await id
console.log(JSON.stringify({ memory, sqlite, desfeita: (await store.counts(0)).waiting === before }))
