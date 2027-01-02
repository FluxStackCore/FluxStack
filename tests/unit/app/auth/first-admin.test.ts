import './setup'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { authConfig } from '@config/system/auth.config'
import { onError } from '@core/server/monitoring'
import { initAuth } from '@server/auth'
import { firstAdmin } from '@server/auth/firstAdmin'
import { InMemoryUserProvider } from '@server/auth/providers/InMemoryProvider'

const EMAIL = 'ana@exemplo.com'
let accounts: InMemoryUserProvider
const errors: string[] = []
onError((error) => void errors.push(String(error)))

const start = (adminEmail: string, adminPassword: string) => {
  Object.assign(authConfig.accounts, { adminEmail, adminPassword })
  return firstAdmin()
}
const account = () => accounts.retrieveByCredentials({ email: EMAIL })
const accepts = async (password: string) => accounts.validateCredentials((await account())!, { password })

beforeEach(() => {
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  vi.spyOn(console, 'error').mockImplementation(() => {})
  errors.length = 0
  accounts = new InMemoryUserProvider()
  initAuth({ provider: accounts })
})
afterEach(() => {
  Object.assign(authConfig.accounts, { adminEmail: '', adminPassword: '' })
  vi.restoreAllMocks()
})

it('cria a conta ao ligar; nas próximas vezes não mexe nela, nem na senha trocada', async () => {
  await start(EMAIL, 'primeira-senha')
  expect((await account())?.getRoles?.()).toEqual(['admin'])
  expect(await accepts('primeira-senha')).toBe(true)
  await accounts.updateAccount((await account())!, { password: 'trocada-no-site' })
  await start(EMAIL, 'primeira-senha')
  expect(await accepts('trocada-no-site')).toBe(true)
})

it('conta que ninguém confirmou: a senha de quem a criou deixa de valer', async () => {
  await accounts.createUser({ name: 'Estranho', email: EMAIL, password: 'do-estranho' })
  await start(EMAIL, 'da-dona-123')
  expect([await accepts('do-estranho'), await accepts('da-dona-123')]).toEqual([false, true])
})

it('sem senha: promove só a conta confirmada, e o site liga do mesmo jeito', async () => {
  await start(EMAIL, '')
  expect(await account()).toBeNull()
  expect(errors.join()).toContain('AUTH_ADMIN_PASSWORD precisa ter')
  const user = await accounts.createUser({ name: 'Ana', email: EMAIL, password: 'a-dela-123' })
  await accounts.updateAccount(user, { emailVerified: true })
  await start(EMAIL, '')
  expect((await account())?.getRoles?.()).toEqual(['admin'])
  expect(await accepts('a-dela-123')).toBe(true)
})

it('sem AUTH_ADMIN_EMAIL não faz nada', async () => {
  await start('', 'qualquer-uma')
  expect(errors).toEqual([])
})
