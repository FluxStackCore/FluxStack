// Login por Server Action num projeto cujo guard padrão é `token`: o formulário do
// navegador precisa de cookie, e só o guard `session` grava um.
import { beforeAll, expect, it, vi } from 'vitest'

vi.hoisted(() => {
  process.env.AUTH_DEFAULT_GUARD = 'token'
})

import './setup'
import { openAction } from '@core/plugins/built-in/rsc/action-context'
import { authConfig } from '@config/system/auth.config'
import { initAuth } from '@server/auth'
import { actionGuard, currentUser, login, register } from '@server/auth/action'

const account = { name: 'Ana', email: 'ana@exemplo.com', password: 'segredo123' }

beforeAll(() => {
  initAuth()
})

/** Uma ação com os cookies dados; devolve o resultado e os cookies depois dela. */
async function act<T>(cookie: string, run: () => Promise<T>) {
  const action = openAction(new Request('http://app.test/entrar', { method: 'POST', headers: { cookie } }), '127.0.0.1')
  const result = await action.run(run)
  const written = action.setCookies().map((line) => line.split(';')[0])
  return { result, cookie: written.join('; ') }
}

it('criar conta, entrar e sair valem para a próxima ação', async () => {
  expect(authConfig.defaults.guard).toBe('token')

  const created = await act('', () => register(account))
  expect((await act(created.cookie, currentUser)).result?.toJSON().name).toBe('Ana')

  const entered = await act('', () => login(account))
  expect(entered.result.ok).toBe(true)
  expect((await act(entered.cookie, currentUser)).result?.toJSON().name).toBe('Ana')

  await act(entered.cookie, () => actionGuard().logout())
  expect((await act(entered.cookie, currentUser)).result).toBeNull()
})

it('senha errada não entra', async () => {
  const { result, cookie } = await act('', () => login({ ...account, password: 'errada123' }))
  expect(result.ok).toBe(false)
  expect(cookie).toBe('')
})
