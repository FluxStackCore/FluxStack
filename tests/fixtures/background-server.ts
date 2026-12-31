// Servidor de verdade com tarefas no SQLite, ligado por tests/integration/background/process.test.ts.
import { appendFileSync } from 'fs'
import { Elysia } from 'elysia'
import { FluxStackFramework } from '@core/server'
import { jobs } from '@core/server/jobs'
import { after, defineJob } from '@server/background'
import { db } from '@server/db'
import { SqliteJobStore } from '@server/db/jobs'

jobs.use(new SqliteJobStore())
const note = (text: string) => appendFileSync(process.env.NOTES_FILE!, `${text}\n`)

const slow = defineJob({
  name: 'lenta',
  run: async ({ ms }: { ms: number }, { attempt }) => {
    note(`começou ${attempt}`)
    await Bun.sleep(ms)
    note(`terminou ${attempt}`)
  },
})

// O tempo de espera por quem caiu já passou.
if (process.env.LEASE_EXPIRED) db().exec('UPDATE jobs SET run_at = 0 WHERE running = 1')

const framework = new FluxStackFramework()
framework.routes(
  new Elysia({ prefix: '/api' })
    .get('/tarefa/:ms', async ({ params }) => String(await slow.enqueue({ ms: Number(params.ms) })))
    .get('/after', () => {
      after(async () => {
        await Bun.sleep(400)
        note('after')
      })
      return 'ok'
    })
    .get('/queda', () => {
      setTimeout(() => process.kill(process.pid, 'SIGKILL'), 10)
      return 'ok'
    })
    .get('/para', () => {
      setTimeout(() => process.emit('SIGTERM'), 50)
      return 'ok'
    }),
)
await framework.listen()
console.log('PRONTO')
