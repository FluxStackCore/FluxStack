// Um servidor como o de `create-fluxstack --db postgres`: contas, sessões e tarefas no Postgres de DATABASE_URL.
// Ligado, vários de uma vez, por tests/integration/db/postgres-server.test.ts. A tabela `rodou` é criada pelo teste.
import { Elysia } from 'elysia'
import { FluxStackFramework } from '@core/server'
import { jobs } from '@core/server/jobs'
import { initAuth } from '@server/auth'
import { defineJob } from '@server/background'
import { migrate, sql } from '@server/db/postgres'
import { PostgresUserProvider } from '@server/db/postgres/accounts'
import { PostgresJobStore } from '@server/db/postgres/jobs'
import { PostgresSessionStore } from '@server/db/postgres/sessions'
import { ready } from '@server/ready'
import { apiRoutes } from '@server/routes'

const name = process.env.SERVIDOR ?? '?'
await migrate()
initAuth({ provider: new PostgresUserProvider(), sessionStore: new PostgresSessionStore() })
jobs.use(new PostgresJobStore())
ready.check('banco', () => sql`SELECT 1`)

const note = (task: number, from: number) =>
  sql`INSERT INTO rodou (tarefa, quem, de, ate) VALUES (${task}, ${name}, ${from}, ${Date.now()})`
const count = defineJob({ name: 'conta', run: ({ n }: { n: number }) => note(n, Date.now()) })
const single = defineJob({
  name: 'uma-por-vez',
  single: true,
  run: async ({ n }: { n: number }) => {
    const from = Date.now()
    await Bun.sleep(30)
    await note(n, from)
  },
})

// Só existe para ser marcada: todos os servidores a declaram ao ligar, e ela fica uma vez só na fila.
defineJob({ name: 'agendada', every: '0 3 1 1 *', run: () => {} })

const framework = new FluxStackFramework()
framework.routes(
  new Elysia()
    .get('/quem', () => name)
    // De `de` até `ate`, sem incluí-lo; do 10000 em diante, as que rodam uma de cada vez.
    .get('/enfileira/:de/:ate', async ({ params }) => {
      for (let n = Number(params.de); n < Number(params.ate); n++) await (n < 10_000 ? count : single).enqueue({ n })
      return 'ok'
    })
    .use(apiRoutes),
)
await framework.listen()
console.log('PRONTO')
