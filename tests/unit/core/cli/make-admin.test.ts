import { expect, it, vi } from 'vitest'
import '../../app/auth/setup'
import { makeAdmin } from '@core/cli/commands/make-admin'
import { InMemoryUserProvider } from '@server/auth/providers/InMemoryProvider'

it('cria a conta que falta e só pergunta nesse caso', async () => {
  const accounts = new InMemoryUserProvider()
  const ask = vi.fn(async () => ({ name: 'Ana', password: 'segredo123' }))
  expect(await makeAdmin(accounts, ' Ana@Exemplo.com ', ask)).toBe('created')
  const ana = (await accounts.retrieveByCredentials({ email: 'ana@exemplo.com' }))!
  expect(ana.getRoles?.()).toEqual(['admin'])
  expect(await accounts.validateCredentials(ana, { password: 'segredo123' })).toBe(true)

  await accounts.createUser({ name: 'Bia', email: 'bia@exemplo.com', password: 'segredo123' })
  expect(await makeAdmin(accounts, 'bia@exemplo.com', ask)).toBe('promoted')
  expect(await makeAdmin(accounts, 'bia@exemplo.com', ask)).toBe('already')
  expect(ask).toHaveBeenCalledTimes(1)
  await expect(makeAdmin(accounts, 'ana', ask)).rejects.toThrow('Not an e-mail')
})
