// O caminho das contas nas três formas de guardar: `bun tests/fixtures/account-stores.ts memoria|sqlite|postgres`.
// Rodado por tests/integration/auth/account-stores.test.ts, que exige a mesma resposta das três.
import { makeAdmin } from '@core/cli/commands/make-admin'
import { jobs, type JobStore } from '@core/server/jobs'
import { serverLog } from '@core/utils/server-log'
import { getAuthManager, initAuth, type AuthOptions } from '@server/auth'
import { attemptLogin, registerUser } from '@server/auth/accounts'

async function storage(variant: string): Promise<AuthOptions & { queue?: JobStore }> {
  if (variant === 'sqlite') {
    const { SqliteUserProvider } = await import('@server/db/accounts')
    const { SqliteSessionStore } = await import('@server/db/sessions')
    const { SqliteJobStore } = await import('@server/db/jobs')
    return { provider: new SqliteUserProvider(), sessionStore: new SqliteSessionStore(), queue: new SqliteJobStore() }
  }
  if (variant === 'postgres') {
    const { migrate } = await import('@server/db/postgres')
    const { PostgresUserProvider } = await import('@server/db/postgres/accounts')
    const { PostgresSessionStore } = await import('@server/db/postgres/sessions')
    const { PostgresJobStore } = await import('@server/db/postgres/jobs')
    await migrate()
    return {
      provider: new PostgresUserProvider(),
      sessionStore: new PostgresSessionStore(),
      queue: new PostgresJobStore(),
    }
  }
  return {}
}

const { queue, ...options } = await storage(process.argv[2] ?? '')
serverLog.warn = () => {}
initAuth(options)
if (queue) jobs.use(queue)
jobs.start()

const provider = getAuthManager().getProvider('users')!
const PASSWORD = 'segredo123'
const account = async (email: string) => (await provider.retrieveByCredentials({ email }))!

/** Um navegador: guarda os cookies e tem um endereço. */
function browser(ip = '10.0.0.1') {
  const jar: Record<string, string> = {}
  const context = {
    headers: {},
    cookie: new Proxy({} as Record<string, { value: string; set: () => void } | undefined>, {
      get: (_, name) => (jar[String(name)] === undefined ? undefined : { value: jar[String(name)]!, set: () => {} }),
    }),
    setCookie: (name: string, value: string) => void (value ? (jar[name] = value) : delete jar[name]),
    removeCookie: (name: string) => void delete jar[name],
    ip,
  }
  return {
    context,
    login: async (email: string, password = PASSWORD) =>
      (await attemptLogin({ email, password }, context, 'session')).ok,
    who: async () => (await getAuthManager().freshGuard('session', context).user())?.toJSON().email ?? null,
  }
}

async function admin() {
  const email = 'dono@x.com'
  const stranger = browser('203.0.113.9')
  await registerUser({ name: 'Estranho', email, password: 'do-estranho' }, stranger.context, 'session')
  const ask = {
    create: async () => ({ name: 'Dono', password: PASSWORD }),
    newPassword: async () => 'do-dono-123',
    confirm: async () => true,
  }
  const result = await makeAdmin(provider, email, ask)
  return {
    resultado: result,
    sessaoDoEstranho: await stranger.who(),
    entram: [await browser().login(email, 'do-estranho'), await browser().login(email, 'do-dono-123')],
    papel: (await account(email)).getRoles?.(),
    deNovo: await makeAdmin(provider, email, ask),
  }
}

const report = { admin: await admin() }
console.log(`RESULTADO ${JSON.stringify(report)}`)
process.exit(0)
