import { LiveError } from '@fluxstack/live/client'
import { expect, it } from 'vitest'
import { liveErrorOf, liveErrorText } from '@client/src/lib/live-errors'

it('o que o Live diz em inglês aparece em português, pelo código', () => {
  expect(liveErrorText('AUTH_DENIED', 'AUTH_DENIED: Authentication required')).toContain('Você não tem acesso')
  expect(liveErrorOf(new LiveError('RATE_LIMITED', 'Rate limit exceeded'))).toContain('Muitas ações')
  expect(liveErrorOf(new LiveError('TIMEOUT', 'Request timeout after 10000ms'))).toContain('demorou')
})

it('o texto de um erro do app é mantido', () => {
  expect(liveErrorOf(new LiveError('ACTION_FAILED', 'Escreva a mensagem'))).toBe('Escreva a mensagem')
  expect(liveErrorOf(new LiveError('SALA_CHEIA', 'A sala está cheia'))).toBe('A sala está cheia')
  expect(liveErrorOf(new Error('Senha incorreta'))).toBe('Senha incorreta')
  expect(liveErrorText(null, null)).toBe('Algo deu errado. Tente de novo.')
})
