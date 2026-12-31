// O caminho das contas nas três formas de guardar: `bun tests/fixtures/account-stores.ts memoria|sqlite|postgres`.
// Rodado por tests/integration/auth/account-stores.test.ts, que exige a mesma resposta das três.
import { makeAdmin } from '@core/cli/commands/make-admin'
import { jobs, type JobStore } from '@core/server/jobs'
import { serverLog } from '@core/utils/server-log'
import { getAuthManager, initAuth, type AuthOptions } from '@server/auth'
import {
  requestEmailVerification,
  requestPasswordReset,
  resetPassword,
  undoEmailChange,
  verifyEmail,
} from '@server/auth/accountEmails'
import { authConfig } from '@config/system/auth.config'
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
  await provider.updateAccount?.(await create(email), { emailVerified: true })
  const [phone, thief] = [browser(), browser('203.0.113.9')]
  await phone.login(email)
  await thief.login(email)
  const move = async (to: string) => {
    const guard = getAuthManager().freshGuard('session', thief.context)
    await requestEmailVerification((await guard.user())!, thief.context.ip, to)
    return verifyEmail((await link(to)).token, { guard, context: thief.context })
  }
  const moved = await move(first)
  const afterFirst = { celular: await phone.who(), quemConfirmou: await thief.who() }
  const warning = await link(email)
  await move(second)
  const guard = getAuthManager().freshGuard('session', thief.context)
  const locked = await changeOwnPassword({ guard, context: thief.context }, PASSWORD, 'do-invasor')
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

/** A pessoa errou o e-mail no cadastro e corrigiu: o dono do endereço errado não recebe link nem reserva. */
async function typo() {
  const [wrong, right] = ['ama@y.com', 'ana@y.com']
  await requestEmailVerification(await create(wrong), '10.0.0.1', right)
  const moved = (await verifyEmail((await link(right)).token)).ok
  await idle()
  const links = sent.filter((message) => message.to === wrong).length
  const signUp = await registerUser({ name: 'X', email: wrong, password: 'qualquer-1' }, browser().context)
  return { trocou: moved, linksParaOErrado: links, enderecoLivre: signUp.ok }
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

/** Estranhos erram a senha da dona até o teto da conta, e depois erram muito a partir do endereço dela. */
async function limits() {
  const email = 'dona@x.com'
  await create(email)
  const [mine, newDevice] = [browser('198.51.100.1'), browser('198.51.100.2')]
  await mine.login(email)
  const { failuresPerAccount, failuresPerHour, maxAttempts } = authConfig.rateLimit
  // Cada pedido de uma rede IPv6 diferente: o limite por endereço não pega nenhum.
  for (let i = 0; i <= failuresPerAccount; i++) await browser(`2001:db8:${i.toString(16)}::1`).login(email, 'palpite-1')
  const locked = [await browser('192.0.2.1').login(email), await newDevice.login(email), await mine.login(email)]

  await requestPasswordReset(email, '198.51.100.2')
  await resetPassword((await link(email)).token, 'da-dona-123', newDevice.context)
  const released = await newDevice.login(email, 'da-dona-123')

  for (let i = 0; i <= failuresPerHour; i++) await browser('198.51.100.9').login(`x${i}@x.com`, 'errada-123')
  // O navegador dela já entrou nessa conta; e o de antes da troca de senha não conta mais.
  newDevice.context.ip = mine.context.ip = '198.51.100.9'
  const sameAddress = [
    await browser('198.51.100.9').login(email, 'da-dona-123'),
    await newDevice.login(email, 'da-dona-123'),
    await mine.login(email, 'da-dona-123'),
  ]
  // O mesmo /64 é um endereço só.
  let checked = 0
  for (let i = 0; i < maxAttempts + 3; i++) {
    const result = await attemptLogin({ email, password: 'errada-1' }, browser(`2001:db9::${i + 1}`).context, 'session')
    if (!result.ok && result.retryAfter === undefined) checked++
  }
  return { trancada: locked, peloLink: released, mesmoEndereco: sameAddress, mesmaRede: checked - maxAttempts }
}

/** Um estranho gasta a cota de mensagens da dona: a resposta não muda, e ela já tem os links. */
async function quotas() {
  const email = 'cota@x.com'
  await create(email)
  const { emailsPerHour } = authConfig.rateLimit
  const answers = []
  for (let i = 0; i < emailsPerHour + 2; i++) answers.push((await requestPasswordReset(email, `203.0.113.${i}`)).ok)
  const other = await create('outra@x.com')
  for (let i = 0; i < emailsPerHour; i++) await requestEmailVerification(other, '203.0.113.7', email)
  const own = await requestEmailVerification(await account(email), '198.51.100.1')
  await idle()
  const received = sent.filter((message) => message.to === email && message.page === '/entrar/nova-senha')
  return { respostas: [...new Set(answers)], recebidas: received.length - emailsPerHour, confirmaA: own.ok }
}

const report = {
  emailErrado: await typo(),
  cotas: await quotas(),
  limites: await limits(),
  custoDoHash: await newHashCost(),
  admin: await admin(),
  trocaDeEmail: await emailChange(),
}
console.log(`RESULTADO ${JSON.stringify(report)}`)
process.exit(0)
