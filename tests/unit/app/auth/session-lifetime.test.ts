// Sessão que renova com o uso, com um limite contado do login.
import './setup'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { SessionGuard } from '@server/auth/guards/SessionGuard'
import { InMemoryUser, InMemoryUserProvider } from '@server/auth/providers/InMemoryProvider'
import { SessionManager } from '@server/auth/sessions/SessionManager'
import { MemoryCacheDriver } from '@server/cache/MemoryDriver'
import type { CookieOptions, RequestContext } from '@server/auth/contracts'

const HOUR = 3_600_000
const account = { name: 'Ana', email: 'ana@x.com', password: 'segredo1' }
let sessions: SessionManager
let provider: InMemoryUserProvider

beforeEach(() => {
  vi.useFakeTimers({ now: Date.UTC(2026, 0, 1), toFake: ['Date'] })
  sessions = new SessionManager(new MemoryCacheDriver(), { lifetime: 7200, maxLifetime: 5 * 3600 })
  provider = new InMemoryUserProvider()
})
afterEach(() => vi.useRealTimers())

/** Um navegador: guarda o cookie e faz pedidos. */
function browser() {
  let cookie = ''
  let options: CookieOptions | undefined
  const guard = () => {
    const context: RequestContext = {
      headers: { cookie: `fluxstack_session=${cookie}` },
      cookie: {},
      setCookie(name, value, given) {
        if (name === 'fluxstack_session') [cookie, options] = [value, given]
      },
      removeCookie: () => {},
      ip: '127.0.0.1',
    }
    const guard = new SessionGuard('session', provider, sessions)
    guard.setRequest(context)
    return guard
  }
  return {
    guard,
    logged: () => guard().check(),
    login: async () => (await guard().attempt(account)) !== null,
    cookieAge: () => options?.maxAge,
    cookie: () => cookie,
    options: () => options,
  }
}
const later = (ms: number) => vi.setSystemTime(Date.now() + ms)

it('sair apaga o cookie de sessão com o domínio e o caminho com que ele foi gravado', async () => {
  sessions = new SessionManager(new MemoryCacheDriver(), { domain: 'site.com', path: '/app', secure: true })
  await provider.createUser(account)
  const ana = browser()
  await ana.login()
  await ana.guard().logout()
  expect(ana.cookie()).toBe('')
  expect(ana.options()).toMatchObject({ maxAge: 0, domain: 'site.com', path: '/app', secure: true })
})

it('quem usa o site continua logado depois do prazo; quem some, sai', async () => {
  await provider.createUser(account)
  const ana = browser()
  await ana.login()
  later(1.5 * HOUR)
  expect(await ana.logged()).toBe(true)
  later(1.5 * HOUR)
  expect(await ana.logged()).toBe(true)
  later(2.1 * HOUR)
  expect(await ana.logged()).toBe(false)
})

it('nem o uso contínuo passa do limite contado do login', async () => {
  await provider.createUser(account)
  const ana = browser()
  await ana.login()
  for (let i = 0; i < 4; i++) {
    later(HOUR)
    expect(await ana.logged()).toBe(true)
  }
  later(1.01 * HOUR)
  expect(await ana.logged()).toBe(false)
  // Entrar de novo começa outra contagem.
  await ana.login()
  later(HOUR)
  expect(await ana.logged()).toBe(true)
})

it('limite menor depois de um deploy: entrar de novo vale na primeira vez', async () => {
  const cache = new MemoryCacheDriver()
  sessions = new SessionManager(cache, { lifetime: 7200, maxLifetime: 5 * 3600 })
  await provider.createUser(account)
  const ana = browser()
  await ana.login()
  later(HOUR)
  sessions = new SessionManager(cache, { lifetime: 7200, maxLifetime: 1800 })
  await ana.login()
  expect(await ana.logged()).toBe(true)
})

it('o cookie dura até o limite: quem decide o prazo é o servidor', async () => {
  await provider.createUser(account)
  const ana = browser()
  await ana.login()
  expect(ana.cookieAge()).toBe(5 * 3600)
})

it('nem todo pedido grava: a sessão recém-usada fica como está', async () => {
  const cache = new MemoryCacheDriver()
  sessions = new SessionManager(cache, { lifetime: 7200 })
  await provider.createUser(account)
  const ana = browser()
  await ana.login()
  const set = vi.spyOn(cache, 'set')
  await ana.logged()
  later(60_000)
  await ana.logged()
  expect(set).not.toHaveBeenCalled()
})

it('a renovação não traz de volta uma sessão encerrada ao mesmo tempo', async () => {
  await provider.createUser(account)
  const ana = browser()
  await ana.login()
  later(HOUR)
  await Promise.all([ana.logged(), ana.guard().logout(), ana.logged()])
  expect(await ana.logged()).toBe(false)
})

it('trocar a senha encerra as outras sessões, sem o app fazer nada', async () => {
  const user = (await provider.createUser(account)) as InMemoryUser
  const [casa, celular] = [browser(), browser()]
  await casa.login()
  await celular.login()
  user.passwordHash = await Bun.password.hash('outra-senha')
  expect(await celular.logged()).toBe(false)
  // Quem trocou continua, entrando de novo com a conta que já conferiu.
  await casa.guard().login(user)
  expect(await casa.logged()).toBe(true)
})

it('endAll encerra as sessões da pessoa, também as que só vivem porque renovaram', async () => {
  const user = await provider.createUser(account)
  const [casa, celular] = [browser(), browser()]
  await casa.login()
  await celular.login()
  later(1.5 * HOUR)
  await casa.logged()
  await celular.logged()
  later(1.5 * HOUR)
  await sessions.endAll(user.getAuthId())
  expect([await casa.logged(), await celular.logged()]).toEqual([false, false])
})
