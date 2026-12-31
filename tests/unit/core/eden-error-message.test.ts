import type { Elysia } from 'elysia'
import { describe, expect, it, vi } from 'vitest'
import { createEdenClient, getErrorMessage } from '@core/client/api/eden'
import { API_WRITE_EVENT } from '@core/utils/api-write-event'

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

it('gravar pelo cliente avisa a página, ler não: o que foi buscado antes pode ter ficado velho', async () => {
  const written = vi.fn()
  vi.stubGlobal('window', { dispatchEvent: ({ type }: Event) => written(type), location: { origin: 'http://site' } })
  vi.stubGlobal('localStorage', { getItem: () => null })
  vi.stubGlobal('fetch', async () => Response.json({ ok: true }))
  const api = createEdenClient<Elysia>({ getBaseUrl: () => 'http://site', enableLogging: false }) as unknown as {
    notas: { get: () => Promise<unknown>; post: (body: object) => Promise<unknown> }
  }
  await api.notas.get()
  expect(written).not.toHaveBeenCalled()
  await api.notas.post({ texto: 'oi' })
  expect(written).toHaveBeenCalledWith(API_WRITE_EVENT)
  vi.unstubAllGlobals()
})
