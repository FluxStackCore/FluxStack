// O login do site (cookie) chega à conexão Live e acompanha o que acontece com a sessão.
import './setup'
import { afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest'
import type { LiveServer } from '@fluxstack/live'
import type { LiveConnection } from '@fluxstack/live-client'
import { openAction } from '@core/plugins/built-in/rsc/action-context'
import { setLiveServer } from '@core/server/live/live-server'
import { LiveComponent } from '@core/types/types'
import { authConfig } from '@config/system/auth.config'
import { sessionConfig } from '@config/system/session.config'
import { getAuthManager, getSessionManager, initAuth } from '@server/auth'
import { actionGuard, login, register } from '@server/auth/action'
import { accountChanged, SessionLiveAuth } from '@server/auth/live'
import type { InMemoryUser } from '@server/auth/providers/InMemoryProvider'
import { LiveAdminPanel } from '@server/live/LiveAdminPanel'
import { authRoutes } from '@server/routes/auth.routes'
import { connectLive, startLiveServer, until, type MemoryNet } from '../../../utils/live-server'

class Notes extends LiveComponent<{ who: string }> {
  static override componentName = 'Notes'
  static override publicActions = ['roles'] as const
  static defaultState = { who: '' }
  static auth = { required: true }
  protected override onMount() {
    this.state.who = String(this.$auth.session?.name)
  }
  roles() {
    return this.$auth.session?.roles
  }
}
class Admin extends Notes {
  static override componentName = 'Admin'
  static override auth = { required: true, roles: ['admin'] }
}

const ana = { name: 'Ana', email: 'ana@x.com', password: 'segredo1' }
let net: MemoryNet
let server: LiveServer
let auth: SessionLiveAuth
const open: LiveConnection[] = []

beforeAll(async () => {
  ;({ net, server } = await startLiveServer([Notes, Admin, LiveAdminPanel], []))
  setLiveServer(server)
})
beforeEach(() => {
  vi.spyOn(console, 'log').mockImplementation(() => {})
  initAuth()
  auth = new SessionLiveAuth()
  server.useAuth(auth)
})
afterEach(() => {
  auth.stop()
  for (const connection of open.splice(0)) connection.destroy()
  vi.restoreAllMocks()
  vi.useRealTimers()
})

async function act<T>(cookie: string, run: () => Promise<T>) {
  const action = openAction(new Request('http://app.test/', { headers: { cookie } }), '127.0.0.1')
  const result = await action.run(run)
  return {
    result,
    cookie: action
      .setCookies()
      .map((line) => line.split(';')[0])
      .join('; '),
    raw: action.setCookies,
  }
}
const enter = async () => (await act('', () => login(ana))).cookie

async function ticketFor(cookie: string): Promise<string | null> {
  const response = await authRoutes.handle(new Request('http://app.test/auth/live-ticket', { headers: { cookie } }))
  expect(response.headers.get('cache-control')).toBe('private, no-store')
  return ((await response.json()) as { ticket: string | null }).ticket
}
/** Uma aba aberta com o cookie dado. */
async function tab(cookie: string) {
  const connection = await connectLive(net)
  open.push(connection)
  await connection.authenticate({ ticket: await ticketFor(cookie) })
  const mount = async (component: string) => {
    const message = { type: 'COMPONENT_MOUNT', componentId: `t${Math.random()}`, payload: { component, props: {} } }
    const reply = await connection.sendMessageAndWait(message as Parameters<typeof connection.sendMessageAndWait>[0])
    return (reply.result as { componentId: string }).componentId
  }
  const call = async (componentId: string, action: string, payload = {}) =>
    (await connection.sendMessageAndWait({ type: 'CALL_ACTION', componentId, action, payload })).result
  return { connection, mount, call, name: () => connection.state.auth.session?.name ?? null }
}
const account = async () =>
  (await getAuthManager().getProvider('users')?.retrieveByCredentials({ email: ana.email })) as InMemoryUser

it('quem entrou no site está logado no Live; quem não entrou, não', async () => {
  const { cookie } = await act('', () => register(ana))
  const aba = await tab(cookie)
  expect(aba.name()).toBe('Ana')
  await aba.mount('Notes')
  expect(aba.connection.state.auth.session).toMatchObject({ id: '1', email: ana.email, roles: [] })

  expect(await ticketFor('')).toBeNull()
  expect(await ticketFor(`fluxstack_session=${'0'.repeat(64)}`)).toBeNull()
})

it('o bilhete vale uma vez, por pouco tempo, e não mostra a sessão', async () => {
  const { cookie } = await act('', () => register(ana))
  const ticket = await ticketFor(cookie)
  expect(cookie).not.toContain(String(ticket))
  expect((await auth.authenticate({ ticket }))?.session?.id).toBe('1')
  expect(await auth.authenticate({ ticket })).toBeNull()
  expect(await auth.authenticate({ ticket: cookie.split('fluxstack_session=')[1]?.slice(0, 64) })).toBeNull()

  const late = await ticketFor(cookie)
  vi.useFakeTimers({ now: Date.now() + 31_000, toFake: ['Date'] })
  expect(await auth.authenticate({ ticket: late })).toBeNull()
})

it('sair numa aba vale na hora nas outras, e só nesta sessão', async () => {
  const { cookie } = await act('', () => register(ana))
  const celular = await tab(await enter())
  const [aba1, aba2] = [await tab(cookie), await tab(cookie)]
  const [notes, other] = [await aba2.mount('Notes'), await celular.mount('Notes')]
  await act(cookie, () => actionGuard().logout())

  await until(() => aba1.name() === null && aba2.name() === null, 'as abas saírem')
  expect(server.registry.getComponent(notes)).toBeUndefined()
  expect(await aba2.call(notes, 'roles')).toBeUndefined()
  expect(await celular.call(other, 'roles')).toEqual([])
})

it('sair enquanto a conexão ainda está entrando vale para ela também', async () => {
  const { cookie } = await act('', () => register(ana))
  const connection = await connectLive(net)
  open.push(connection)
  const ticket = await ticketFor(cookie)
  const users = getAuthManager().getProvider('users')!
  const find = users.retrieveById.bind(users)
  let left: Promise<unknown> | undefined
  // Banco lento: a pessoa sai depois de a sessão ser lida e antes de a conta chegar.
  vi.spyOn(users, 'retrieveById').mockImplementation(async (id) => {
    left ??= act(cookie, () => actionGuard().logout())
    await left
    return find(id)
  })
  expect(await connection.authenticate({ ticket })).toBe(false)
  expect(connection.state.auth.session ?? null).toBeNull()
})

it('trocar o papel vale nas telas abertas, e a senha trocada encerra', async () => {
  const { cookie } = await act('', () => register(ana))
  const user = await account()
  user.roles = ['admin']
  const aba = await tab(cookie)
  const [admin, notes] = [await aba.mount('Admin'), await aba.mount('Notes')]

  user.roles = ['user']
  await accountChanged(user.id)
  expect(server.registry.getComponent(admin)).toBeUndefined()
  expect(await aba.call(notes, 'roles')).toEqual(['user'])

  user.passwordHash = await Bun.password.hash('nova-senha')
  await accountChanged(user.id)
  await until(() => aba.name() === null, 'a senha nova encerrar')
})

it('o papel admin da conta do site traz as permissões que os exemplos pedem; getPermissions() da conta as substitui', async () => {
  const { cookie } = await act('', () => register(ana))
  const user = await account()
  user.roles = ['admin']
  const aba = await tab(cookie)
  const panel = await aba.mount('LiveAdminPanel')
  expect(await aba.call(panel, 'deleteUser', { userId: '2' })).toEqual({ success: true })

  Object.assign(user, { getPermissions: () => ['users.read'] })
  await accountChanged(user.id)
  await expect(aba.call(panel, 'deleteUser', { userId: '3' })).rejects.toThrow('users.delete')

  // Só o papel admin traz permissões, e o nome do papel é texto livre no banco.
  Object.assign(user, { getPermissions: undefined, roles: ['user', 'constructor'] })
  const comum = await tab(cookie)
  expect(comum.connection.state.auth.session?.permissions).toEqual([])
})

it('a sessão que vence sai na conferência periódica; a que é usada pelo Live continua', async () => {
  const { cookie } = await act('', () => register(ana))
  const [parada, usada] = [await tab(cookie), await tab(await enter())]
  await parada.mount('Notes')
  const notes = await usada.mount('Notes')
  const start = Date.now()
  vi.useFakeTimers({ now: start + sessionConfig.lifetime * 600, toFake: ['Date'] })
  await usada.call(notes, 'roles')
  await auth.check()
  vi.setSystemTime(start + sessionConfig.lifetime * 1100)
  await auth.check()
  await until(() => parada.name() === null, 'a sessão parada vencer')
  expect(await usada.call(notes, 'roles')).toEqual([])
})

it('a sessão mais antiga, tirada pelo teto por pessoa, sai também das telas abertas', async () => {
  const { cookie } = await act('', () => register(ana))
  const [oldest, next] = [await tab(cookie), await tab(await enter())]
  for (let i = 0; i < authConfig.sessions.maxPerUser - 1; i++) await enter()
  await until(() => oldest.name() === null, 'a mais antiga sair')
  expect(next.name()).toBe('Ana')
})

it('encerrar todas as sessões derruba todos os aparelhos', async () => {
  const { cookie } = await act('', () => register(ana))
  const abas = [await tab(cookie), await tab(await enter())]
  await getSessionManager().endAll(1)
  await until(() => abas.every((aba) => aba.name() === null), 'todas saírem')
})

it('a marca de login muda a cada entrada e some ao sair; a sessão continua fora do alcance do JavaScript', async () => {
  const read = (cookies: string[]) => cookies.find((line) => line.startsWith('fluxstack_login='))
  const created = await act('', () => register(ana))
  const again = await act('', () => login(ana))
  const [first, second] = [read(created.raw()), read(again.raw())]
  expect(first).toMatch(/^fluxstack_login=\w+; .*Max-Age=\d+/)
  expect(first).not.toContain('HttpOnly')
  expect(first?.split(';')[0]).not.toBe(second?.split(';')[0])
  expect(created.raw().find((line) => line.startsWith('fluxstack_session='))).toContain('HttpOnly')

  const out = await act(again.cookie, () => actionGuard().logout())
  expect(read(out.raw())).toMatch(/^fluxstack_login=; .*Max-Age=0/)
})
