// A mesma história nas duas filas (memória e SQLite). Rodado no Bun por tests/integration/background/job-stores.test.ts.
import { MemoryJobStore } from '@core/server/jobs'
import { db } from '@server/db'
import { SqliteJobStore } from '@server/db/jobs'
import { story } from './job-story'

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
