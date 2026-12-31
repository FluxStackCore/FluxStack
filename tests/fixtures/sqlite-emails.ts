// Roda no Bun, num processo por fase (ver tests/integration/auth/sqlite-emails.test.ts). A conta foi criada na 1.25: a
// tabela existe, sem a coluna do e-mail confirmado.
import { Database } from 'bun:sqlite'
import { databaseConfig } from '@config/system/database.config'
import { jobs } from '@core/server/jobs'
import { initAuth } from '@server/auth'
import { requestEmailVerification, requestPasswordReset, resetPassword, verifyEmail } from '@server/auth/accountEmails'
import { attemptLogin } from '@server/auth/accounts'
import { Hash } from '@server/auth/HashManager'
import { db } from '@server/db'
import { SqliteUserProvider } from '@server/db/accounts'
import { SqliteJobStore } from '@server/db/jobs'
import { SqliteSessionStore } from '@server/db/sessions'

const [phase, token = ''] = process.argv.slice(2)
const say = (value: unknown) => console.log(`RESULTADO ${JSON.stringify(value)}`)

if (phase === 'antiga') {
  const old = new Database(databaseConfig.sqliteFile, { create: true })
  old.exec(await Bun.file('app/server/db/migrations/0001_contas_sessoes_tarefas.sql').text())
  old
    .query("INSERT INTO users (name, email, password, created_at) VALUES ('Ana', 'ana@x.com', ?, '2026-01-01')")
    .run(await Hash.make('segredo1'))
  old.close()
  process.exit(0)
}

const provider = new SqliteUserProvider()
initAuth({ provider, sessionStore: new SqliteSessionStore() })
jobs.use(new SqliteJobStore())
const account = async (email: string) => (await provider.retrieveByCredentials({ email }))!
const context = { headers: {}, cookie: {}, setCookie: () => {}, removeCookie: () => {}, ip: '127.0.0.1' }
const enters = async (email: string, password: string) => (await attemptLogin({ email, password }, context)).ok

if (phase === 'pede') {
  // A fila não ligou: quem manda é o próximo processo.
  await requestPasswordReset('ana@x.com', '127.0.0.1')
  say((await account('ana@x.com')).toJSON())
} else if (phase === 'manda') {
  jobs.start() // o link sai no terminal
  while ((await jobs.counts()).waiting + (await jobs.counts()).running > 0) await Bun.sleep(20)
} else if (phase === 'usa') {
  const results = await Promise.all([resetPassword(token, 'segredo2'), resetPassword(token, 'segredo3')])
  const password = results[0] ? 'segredo2' : 'segredo3'
  const stale = await account('ana@x.com')
  await provider.updateAccount(stale, { password: 'segredo4' })
  say({
    trocas: results.filter(Boolean).length,
    entrou: await enters('ana@x.com', 'segredo4'),
    deAntes: [await enters('ana@x.com', 'segredo1'), await enters('ana@x.com', password)],
    confirmado: (await account('ana@x.com')).toJSON().emailVerified,
    leituraVelha: await provider.updateAccount(stale, { password: 'segredo5' }),
    emailDeOutra: await provider
      .createUser({ name: 'Bia', email: 'bia@x.com', password: 'segredo1' })
      .then((bia) => provider.updateAccount(bia, { email: 'ana@x.com' }))
      .catch((error: Error) => error.name),
    codigoNoBanco: JSON.stringify([
      db().query('SELECT * FROM sessions').all(),
      db().query('SELECT * FROM jobs').all(),
    ]).includes(token),
  })
} else if (phase === 'troca') {
  await requestEmailVerification(await account('ana@x.com'), '127.0.0.1', 'nova@x.com')
} else if (phase === 'confirma') {
  say([await verifyEmail(token), await enters('nova@x.com', 'segredo4'), await enters('ana@x.com', 'segredo4')])
}
process.exit(0)
