import { expect, it } from 'vitest'
import { deploySecretWarnings } from '@core/utils/deploy-secrets'

const names = (env: Record<string, string>) =>
  deploySecretWarnings({ NODE_ENV: 'production', ...env }).map((text) => /^Sem (\w+), .+ openssl /.exec(text)?.[1])

it('em produção, avisa de cada chave que falta, com o comando', () => {
  expect(names({})).toEqual(['LIVE_STATE_SECRET', 'RSC_ACTIONS_KEY'])
  expect(names({ LIVE_STATE_SECRET: ' ', RSC_ACTIONS_KEY: 'k' })).toEqual(['LIVE_STATE_SECRET'])
  expect(names({ LIVE_STATE_SECRET: 's' })).toEqual(['RSC_ACTIONS_KEY'])
  expect(names({ LIVE_STATE_SECRET: 's', RSC_ACTIONS_KEY: 'k' })).toEqual([])
})

it('a SPA não tem Server Actions', () => {
  expect(names({ RSC_ENABLED: 'false' })).toEqual(['LIVE_STATE_SECRET'])
})

it('fora de produção, nada', () => {
  expect(deploySecretWarnings({ NODE_ENV: 'development' })).toEqual([])
  expect(deploySecretWarnings({})).toEqual([])
})
