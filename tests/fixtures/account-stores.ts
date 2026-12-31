// O caminho das contas nas três formas de guardar: `bun tests/fixtures/account-stores.ts memoria|sqlite|postgres`.
// Rodado por tests/integration/auth/account-stores.test.ts, que exige a mesma resposta das três.
import { makeAdmin } from '@core/cli/commands/make-admin'
import { jobs, type JobStore } from '@core/server/jobs'
import { serverLog } from '@core/utils/server-log'
import { getAuthManager, initAuth, type AuthOptions } from '@server/auth'
import { requestEmailVerification, resetPassword, undoEmailChange, verifyEmail } from '@server/auth/accountEmails'
import { attemptLogin, registerUser } from '@server/auth/accounts'
import { HashManager, setHashManager } from '@server/auth/HashManager'
import { changeOwnPassword } from '@server/auth/ownPassword'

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
const create = (email: string) => provider.createUser({ name: 'Pessoa', email, password: PASSWORD })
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

/** O que o terminal mostra em desenvolvimento: para onde, a página e o código. */
const sent: { to: string; page: string; token: string }[] = []
serverLog.info = (line) => {
  const [, to = '', url = ''] = /^E-mail para (\S+) [\s\S]*\n\s+(\S+)$/.exec(line) ?? []
  if (to) sent.push({ to, page: new URL(url).pathname, token: new URL(url).searchParams.get('token') ?? '' })
}
async function idle() {
  for (;;) {
    const { waiting, running } = await jobs.counts()
    if (waiting + running === 0) return
    await Bun.sleep(5)
  }
}
/** A última mensagem para o endereço. */
async function link(to: string) {
  await idle()
  const found = sent.findLast((message) => message.to === to)
  if (!found) throw new Error(`nenhum e-mail para ${to}`)
  return found
}

/** Alguém descobriu a senha: troca o e-mail duas vezes e a senha. A dona desfaz com o link do primeiro aviso. */
async function emailChange() {
  const [email, first, second] = ['ana@x.com', 'invasor1@x.com', 'invasor2@x.com']
  await create(email)
  const [phone, thief] = [browser(), browser('203.0.113.9')]
  await phone.login(email)
  await thief.login(email)
  const move = async (to: string) => {
    const guard = getAuthManager().freshGuard('session', thief.context)
    await requestEmailVerification((await guard.user())!, thief.context.ip, to)
    return verifyEmail((await link(to)).token, guard)
  }
  const moved = await move(first)
  const afterFirst = { celular: await phone.who(), quemConfirmou: await thief.who() }
  const warning = await link(email)
  await move(second)
  const guard = getAuthManager().freshGuard('session', thief.context)
  const locked = await changeOwnPassword(guard, PASSWORD, 'do-invasor')
  const thiefUndo = await link(first)
  const squatter = await registerUser({ name: 'X', email, password: 'qualquer-1' }, browser('203.0.113.9').context)

  const undone = await undoEmailChange(warning.token)
  return {
    trocou: [moved, afterFirst, locked.ok],
    aviso: warning.page,
    enderecoReservado: squatter.ok,
    desfez: [undone.ok, await undoEmailChange(warning.token)],
    invasor: [
      await thief.who(),
      await browser().login(second, 'do-invasor'),
      await browser().login(email, 'do-invasor'),
    ],
    // O link que foi para o endereço do invasor não toma a conta de volta.
    linkDoInvasor: await undoEmailChange(thiefUndo.token),
    senhaNova: [
      undone.ok && (await resetPassword(undone.resetToken, 'da-dona-123')),
      await phone.login(email, 'da-dona-123'),
    ],
    conta: [(await account(email)).isEmailVerified?.(), await provider.retrieveByCredentials({ email: second })],
  }
}

/** AUTH_BCRYPT_ROUNDS subiu de 4 para 5 depois que a conta foi criada. */
async function newHashCost() {
  const email = 'antiga@x.com'
  await create(email)
  const cost = async () => (await account(email)).getAuthPassword().slice(0, 7)
  const before = await cost()
  setHashManager(new HashManager({ algorithm: 'bcrypt', bcryptRounds: 5 }))
  const [wrong, right] = [browser(), browser()]
  await wrong.login(email, 'errada-123')
  const afterWrong = await cost()
  const entered = await right.login(email)
  const report = [before, afterWrong, await cost(), entered, await right.who(), await browser().login(email)]
  setHashManager(new HashManager({ algorithm: 'bcrypt', bcryptRounds: 4 }))
  return report
}

const report = {
  custoDoHash: await newHashCost(),
  admin: await admin(),
  trocaDeEmail: await emailChange(),
}
console.log(`RESULTADO ${JSON.stringify(report)}`)
process.exit(0)
