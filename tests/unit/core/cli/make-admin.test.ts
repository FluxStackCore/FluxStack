import { beforeEach, describe, expect, it, vi } from 'vitest'
import '../../app/auth/setup'
import { makeAdmin } from '@core/cli/commands/make-admin'
import { InMemoryUserProvider } from '@server/auth/providers/InMemoryProvider'

const EMAIL = 'ana@exemplo.com'
let accounts: InMemoryUserProvider
const ask = {
  create: vi.fn(async () => ({ name: 'Ana', password: 'segredo123' })),
  newPassword: vi.fn(async () => 'da-dona-123'),
  confirm: vi.fn(async () => true),
}
const account = async () => (await accounts.retrieveByCredentials({ email: EMAIL }))!
const accepts = async (password: string) => accounts.validateCredentials(await account(), { password })

beforeEach(() => {
  accounts = new InMemoryUserProvider()
  vi.clearAllMocks()
})

it('sem conta: pergunta nome e senha e cria', async () => {
  expect(await makeAdmin(accounts, ' Ana@Exemplo.com ', ask)).toBe('created')
  expect((await account()).getRoles?.()).toEqual(['admin'])
  expect(await accepts('segredo123')).toBe(true)
  expect(await makeAdmin(accounts, EMAIL, ask)).toBe('already')
  expect(ask.create).toHaveBeenCalledTimes(1)
})

describe('a conta já existe', () => {
  beforeEach(() => accounts.createUser({ name: 'Estranho', email: EMAIL, password: 'do-estranho' }))

  it('e-mail não confirmado: um estranho pode tê-la criado, e a senha dele deixa de valer', async () => {
    expect(await makeAdmin(accounts, EMAIL, ask)).toBe('promoted')
    expect(ask.newPassword).toHaveBeenCalledWith(expect.objectContaining({ name: 'Estranho', email: EMAIL }))
    expect(await accepts('do-estranho')).toBe(false)
    expect(await accepts('da-dona-123')).toBe(true)
    expect((await account()).isEmailVerified?.()).toBe(true)
  })

  it('e-mail não confirmado: sem a senha nova, nada muda, nem para quem já era admin', async () => {
    ask.newPassword.mockRejectedValue(new Error('no terminal'))
    await expect(makeAdmin(accounts, EMAIL, ask)).rejects.toThrow('no terminal')
    expect((await account()).getRoles?.()).toEqual([])
    await accounts.updateAccount(await account(), { role: 'admin' })
    await expect(makeAdmin(accounts, EMAIL, ask)).rejects.toThrow('no terminal')
    ask.newPassword.mockResolvedValue('da-dona-123')
  })

  it('e-mail confirmado: mostra de quem é e espera a confirmação; a senha continua', async () => {
    await accounts.updateAccount(await account(), { emailVerified: true })
    ask.confirm.mockResolvedValueOnce(false)
    expect(await makeAdmin(accounts, EMAIL, ask)).toBe('cancelled')
    expect((await account()).getRoles?.()).toEqual([])
    expect(await makeAdmin(accounts, EMAIL, ask)).toBe('promoted')
    expect(ask.confirm).toHaveBeenLastCalledWith(
      expect.objectContaining({ name: 'Estranho', email: EMAIL, createdAt: expect.any(String) }),
    )
    expect(await accepts('do-estranho')).toBe(true)
    expect(ask.newPassword).not.toHaveBeenCalled()
  })
})

it('recusa o e-mail que as telas não aceitam: a conta não conseguiria entrar', async () => {
  for (const email of ['ana', 'jos\u00e9@exemplo.com', 'ana@caf\u00e9.com', 'ana@exemplo.com,bia@x.com']) {
    await expect(makeAdmin(accounts, email, ask), email).rejects.toThrow('O site não aceita este e-mail')
  }
  expect(ask.create).not.toHaveBeenCalled()
})
