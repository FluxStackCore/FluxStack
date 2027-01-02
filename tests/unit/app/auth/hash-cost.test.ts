// O custo do hash mudou (AUTH_BCRYPT_ROUNDS, AUTH_HASH_ALGORITHM): o login certo regrava o hash, e o errado não diz pelo tempo
// quem tem conta antiga (#123). Nas três formas de guardar: tests/integration/auth/account-stores.test.ts.
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import './setup'
import { serverLog } from '@core/utils/server-log'
import { getAuthManager, initAuth } from '@server/auth'
import { attemptLogin } from '@server/auth/accounts'
import { HashManager, setHashManager } from '@server/auth/HashManager'
import { changeOwnPassword, checkPassword } from '@server/auth/ownPassword'

const ana = { name: 'Ana', email: 'ana@exemplo.com', password: 'segredo123' }
const accounts = () => getAuthManager().getProvider('users')!
const account = async () => (await accounts().retrieveByCredentials({ email: ana.email }))!
const rounds = (bcryptRounds: number) => setHashManager(new HashManager({ algorithm: 'bcrypt', bcryptRounds }))
const cookies: Record<string, string> = {}
const context = () => ({
  headers: {},
  cookie: { fluxstack_session: { value: cookies.fluxstack_session ?? '', set: () => {} } },
  setCookie: (name: string, value: string) => void (cookies[name] = value),
  removeCookie: () => {},
  ip: '10.0.0.1',
})
const enter = async (password = ana.password, email = ana.email) =>
  (await attemptLogin({ email, password }, context(), 'session')).ok
const guard = () => getAuthManager().freshGuard('session', context())

beforeEach(async () => {
  initAuth()
  for (const name of Object.keys(cookies)) delete cookies[name]
  rounds(4)
  await accounts().createUser(ana)
  rounds(6)
})
afterEach(() => vi.restoreAllMocks())

it('o login certo regrava o hash uma vez, e a sessão que nasce vale', async () => {
  const update = vi.spyOn(accounts(), 'updateAccount')
  expect(await enter()).toBe(true)
  expect((await account()).getAuthPassword()).toMatch(/^\$2b\$06\$/)
  expect(await guard().check()).toBe(true)
  expect(await enter()).toBe(true)
  expect(update).toHaveBeenCalledTimes(1)
})

// Dois cliques no botão, ou dois aparelhos: o segundo entrava com a marca do hash antigo, e já saía no pedido seguinte.
it('dois logins juntos numa conta antiga: as duas sessões valem', async () => {
  const provider = accounts()
  const find = provider.retrieveByCredentials.bind(provider)
  // Num banco, cada leitura é uma cópia da conta.
  vi.spyOn(provider, 'retrieveByCredentials').mockImplementation(async (credentials) => {
    const user = await find(credentials)
    return user && Object.assign(Object.create(Object.getPrototypeOf(user)), user)
  })
  const ids: string[] = []
  const browser = () => ({
    ...context(),
    setCookie: (name: string, value: string) => {
      if (name === 'fluxstack_session') ids.push(value)
    },
  })
  const login = () => attemptLogin({ email: ana.email, password: ana.password }, browser(), 'session')
  expect((await Promise.all([login(), login()])).map(({ ok }) => ok)).toEqual([true, true])
  const check = (value: string) =>
    getAuthManager()
      .freshGuard('session', { ...context(), cookie: { fluxstack_session: { value, set: () => {} } } })
      .check()
  expect(await Promise.all(ids.map(check))).toEqual([true, true])
})

it('conferir a senha de quem já está logado não regrava, ou a sessão dele cairia', async () => {
  rounds(4)
  await enter()
  rounds(6)
  expect(await checkPassword(await account(), ana.password)).toEqual({ ok: true })
  expect(await guard().check()).toBe(true)
  expect(await changeOwnPassword({ guard: guard(), context: context() }, ana.password, 'nova-senha')).toEqual({
    ok: true,
  })
})

it('se não der para gravar, a pessoa entra do mesmo jeito', async () => {
  vi.spyOn(serverLog, 'error').mockImplementation(() => {})
  vi.spyOn(accounts(), 'updateAccount').mockRejectedValue(new Error('banco só de leitura'))
  expect(await enter()).toBe(true)
  expect(await guard().check()).toBe(true)
})

it('senha errada gasta o mesmo com conta antiga, com conta nova e sem conta', async () => {
  await enter('errada', 'ninguem@exemplo.com') // cria o hash de comparação
  const work: number[] = []
  const costOf = (hash: string) => 2 ** Number(hash.split('$')[2])
  const { hash, verify } = Bun.password
  vi.spyOn(Bun.password, 'verify').mockImplementation(async (password, stored) => {
    work.push(costOf(String(stored)))
    return verify(password, stored)
  })
  vi.spyOn(Bun.password, 'hash').mockImplementation(async (password, options) => {
    const made = await hash(password, options)
    work.push(costOf(made))
    return made
  })
  const spent = async (email: string) => {
    work.length = 0
    expect(await enter('errada', email)).toBe(false)
    return work.reduce((sum, cost) => sum + cost, 0)
  }
  expect(await spent(ana.email)).toBe(2 ** 6)
  expect(await spent('ninguem@exemplo.com')).toBe(2 ** 6)
})
