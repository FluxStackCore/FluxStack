import './setup'
import { expect, it, vi } from 'vitest'
import { getAuthManager, getSessionManager, initAuth } from '@server/auth'
import { InMemoryUserProvider } from '@server/auth/providers/InMemoryProvider'
import { MemoryCacheDriver } from '@server/cache'

it('usa o provider e o storage que recebeu', async () => {
  const provider = new InMemoryUserProvider()
  const sessionStore = new MemoryCacheDriver()
  initAuth({ provider, sessionStore })
  expect(getAuthManager().getProvider('users')).toBe(provider)
  const set = vi.spyOn(sessionStore, 'set')
  await getSessionManager().create()
  expect(set).toHaveBeenCalled()
})

it('registrar um provider num nome que ninguém usa é erro: as contas iriam para o outro', () => {
  initAuth()
  expect(() => getAuthManager().registerProvider('memory', new InMemoryUserProvider())).toThrow(
    /initAuth\(\{ provider \}\)/,
  )
})
