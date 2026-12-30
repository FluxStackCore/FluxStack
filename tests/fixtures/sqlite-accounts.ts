// Roda no Bun, num processo por fase (ver tests/integration/auth/sqlite.test.ts): só o arquivo do banco passa de uma à outra.
import { openAction } from '@core/plugins/built-in/rsc/action-context'
import { getAuthManager, getSessionManager, initAuth } from '@server/auth'
import { currentUser, login, register } from '@server/auth/action'
import { db } from '@server/db'
import { changePassword, setRole, SqliteUserProvider } from '@server/db/accounts'
import { SqliteSessionStore } from '@server/db/sessions'

const sessionStore = new SqliteSessionStore()
initAuth({ provider: new SqliteUserProvider(), sessionStore })
const ana = { name: 'Ana', email: 'ana@x.com', password: 'segredo1' }

async function act<T>(cookie: string, run: () => Promise<T>) {
  const action = openAction(new Request('http://app.test/', { headers: { cookie } }), '127.0.0.1')
  const result = await action.run(run)
  return {
    result,
    cookie: action
      .setCookies()
      .map((line) => line.split(';')[0])
      .join('; '),
  }
}
const nameWith = async (cookie: string) => (await act(cookie, currentUser)).result?.toJSON().name ?? null

const [phase, cookie = ''] = process.argv.slice(2)
if (phase === 'antes') {
  const created = await act('', () => register(ana))
  console.log(JSON.stringify({ cookie: created.cookie, name: await nameWith(created.cookie) }))
} else {
  const user = await getAuthManager().getProvider('users')?.retrieveByCredentials({ email: ana.email })
  const report: Record<string, unknown> = {
    continuaLogada: await nameWith(cookie),
    senhaCerta: (await act('', () => login(ana))).result.ok,
    senhaErrada: (await act('', () => login({ ...ana, password: 'errada1' }))).result.ok,
    emailRepetido: (await act('', () => register(ana))).result.ok,
    papel: user?.getRoles?.(),
    senhaNoBanco: JSON.stringify(db().query('SELECT * FROM users').all()).includes(ana.password),
    contagem: (await Promise.all(Array.from({ length: 5 }, () => sessionStore.increment('n')))).at(-1),
  }
  await sessionStore.set('curta', 1, 0.01)
  await sessionStore.set('eterna', { a: 1 })
  await Bun.sleep(30)
  report.vencida = await sessionStore.get('curta')
  await sessionStore.gc()
  report.sobrou = [await sessionStore.get('eterna'), db().query("SELECT 1 FROM sessions WHERE key = 'curta'").get()]
  const id = user?.getAuthId() ?? 0
  await setRole(id, 'admin')
  report.papelNovo = (await act(cookie, currentUser)).result?.getRoles?.()
  await changePassword(id, 'segredo2')
  report.senhaTrocada = [
    await nameWith(cookie),
    (await act('', () => login({ ...ana, password: 'segredo2' }))).result.ok,
  ]
  const again = (await act('', () => login({ ...ana, password: 'segredo2' }))).cookie
  await getSessionManager().endAll(id)
  report.depoisDeEncerrar = await nameWith(again)
  console.log(JSON.stringify(report))
}
process.exit(0)
