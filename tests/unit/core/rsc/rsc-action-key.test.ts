import { randomBytes } from 'crypto'
import { describe, expect, it } from 'vitest'
import { actionKeyExpression, actionKeyId, assertActionKey } from '@core/plugins/built-in/rsc/action-key'

const key = randomBytes(32).toString('base64')

describe('chave das Server Actions', () => {
  it('aceita 32 bytes em base64, ou nenhuma', () => {
    expect(() => assertActionKey(key)).not.toThrow()
    expect(() => assertActionKey('')).not.toThrow()
  })

  it.each(['curta', randomBytes(16).toString('base64'), `${key}!`, 'x'.repeat(64)])('recusa %s ao ligar', (bad) => {
    expect(() => assertActionKey(bad)).toThrow('RSC_ACTIONS_KEY')
  })

  it('o identificador muda com a chave e não a revela', () => {
    expect(actionKeyId('')).toBe('')
    expect(actionKeyId(key)).toBe(actionKeyId(key))
    expect(actionKeyId(key)).not.toBe(actionKeyId(randomBytes(32).toString('base64')))
    expect(key).not.toContain(actionKeyId(key))
  })

  it('cada build sorteia a sua', () => {
    expect(actionKeyExpression()).not.toBe(actionKeyExpression())
  })
})
