import { describe, expect, it } from 'vitest'
import { canUseLiveApi } from '@core/server/live/http-access'

describe('acesso às rotas HTTP das salas', () => {
  it('sem token definido: aberto em desenvolvimento, fechado em produção', () => {
    expect(canUseLiveApi(undefined, { token: '', env: 'development' })).toBe(true)
    expect(canUseLiveApi(undefined, { token: '', env: 'production' })).toBe(false)
    expect(canUseLiveApi('Bearer ', { token: '', env: 'production' })).toBe(false)
  })

  it('com token definido: só com ele, em qualquer ambiente', () => {
    for (const env of ['development', 'production'] as const) {
      expect(canUseLiveApi('Bearer segredo', { token: 'segredo', env })).toBe(true)
      for (const wrong of [undefined, null, '', 'segredo', 'Bearer errado1', 'Bearer segredo2']) {
        expect(canUseLiveApi(wrong, { token: 'segredo', env }), String(wrong)).toBe(false)
      }
    }
  })
})
