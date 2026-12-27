import { describe, expect, it } from 'vitest'
import { getErrorMessage } from '@core/client/api/eden'

describe('getErrorMessage', () => {
  it('lê o `error` das rotas da API', () => {
    expect(getErrorMessage({ status: 409, value: { success: false, error: 'E-mail em uso' } })).toBe('E-mail em uso')
  })

  it('prefere a mensagem ao código do erro', () => {
    const value = { success: false, error: 'InvalidCredentials', message: 'Invalid email or password.' }
    expect(getErrorMessage({ status: 401, value })).toBe('Invalid email or password.')
  })

  it('corpo vazio tem uma mensagem genérica', () => {
    expect(getErrorMessage({ status: 500, value: null })).toBe('An error occurred')
  })
})
