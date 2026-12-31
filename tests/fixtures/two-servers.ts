// Um dos dois servidores ligados ao mesmo tempo durante uma troca de versão, com o mesmo banco e a mesma pasta de cache.
// Usado por tests/integration/framework/version-swap.test.ts.
import { Elysia } from 'elysia'
import { FluxStackFramework } from '@core/server'
import { setRscCacheDriver } from '@core/plugins/built-in/rsc'
import { jobs } from '@core/server/jobs'
import { initAuth } from '@server/auth'
import { defineJob } from '@server/background'
import { cached, FileCacheDriver, revalidateTag } from '@server/cache'
import { db } from '@server/db'
import { SqliteUserProvider } from '@server/db/accounts'
import { SqliteJobStore } from '@server/db/jobs'
import { SqliteSessionStore } from '@server/db/sessions'
import { apiRoutes } from '@server/routes'

const name = process.env.SERVIDOR ?? '?'
initAuth({ provider: new SqliteUserProvider(), sessionStore: new SqliteSessionStore() })
jobs.use(new SqliteJobStore())
setRscCacheDriver(new FileCacheDriver({ dir: process.env.PASTA_CACHE ?? '' }))

db().exec('CREATE TABLE IF NOT EXISTS preco (valor INTEGER); CREATE TABLE IF NOT EXISTS rodou (quem TEXT)')
defineJob({
  name: 'agendada',
  every: '0 3 1 1 *',
  run: () => void db().query('INSERT INTO rodou VALUES (?)').run(name),
})
const wake = defineJob({ name: 'acorda', run: () => {} })
const price = cached(() => db().query<{ valor: number }, []>('SELECT valor FROM preco').get()?.valor ?? 0, {
  key: 'preco',
  tags: ['preco'],
})

const framework = new FluxStackFramework()
framework.routes(
  new Elysia()
    .get('/quem', () => name)
    .get('/preco', async () => ({ valor: await price() }))
    .get('/preco/:valor', async ({ params }) => {
      db().exec('DELETE FROM preco')
      db().query('INSERT INTO preco VALUES (?)').run(Number(params.valor))
      await revalidateTag('preco')
      return 'ok'
    })
    .get('/chegou-a-hora', () => {
      db().query("UPDATE jobs SET run_at = 0 WHERE name = 'agendada'").run()
      return 'ok'
    })
    // Uma tarefa nova faz este servidor olhar a fila agora, e não daqui a um minuto.
    .get('/acorda', async () => String(await wake.enqueue()))
    .get('/rodou', () => db().query<{ quem: string }, []>('SELECT quem FROM rodou').all())
    .use(apiRoutes),
)
await framework.listen()
console.log('PRONTO')
