// Item 1 da auditoria: DevAuthProvider (tokens estáticos admin-token etc.) NUNCA
// pode ser registrado em produção, e fora de produção exige opt-in não-negado.
import { describe, it, expect } from 'vitest'
import { shouldEnableDevAuth } from '@app/server/auth/DevAuthProvider'

describe('shouldEnableDevAuth', () => {
  it('desliga em produção mesmo com DEV_AUTH_ENABLED=true', () => {
    expect(shouldEnableDevAuth({ NODE_ENV: 'production', DEV_AUTH_ENABLED: 'true' })).toBe(false)
    expect(shouldEnableDevAuth({ NODE_ENV: 'production' })).toBe(false)
  })

  it('liga em development/test por padrão', () => {
    expect(shouldEnableDevAuth({ NODE_ENV: 'development' })).toBe(true)
    expect(shouldEnableDevAuth({ NODE_ENV: 'test' })).toBe(true)
    expect(shouldEnableDevAuth({})).toBe(true)
  })

  it('respeita opt-out explícito (DEV_AUTH_ENABLED=false/0/no/off)', () => {
    for (const v of ['false', '0', 'no', 'off', 'FALSE']) {
      expect(shouldEnableDevAuth({ NODE_ENV: 'development', DEV_AUTH_ENABLED: v })).toBe(false)
    }
  })
})

describe('app/server/index.ts', () => {
  it('registra o DevAuthProvider só via shouldEnableDevAuth()', async () => {
    const { readFileSync } = await import('fs')
    const src = readFileSync('app/server/index.ts', 'utf8')
    // Registro incondicional (o bug original) não pode voltar.
    expect(src).not.toMatch(/^registerAuthProvider\(new DevAuthProvider\(\)\)/m)
    expect(src).toMatch(/if \(shouldEnableDevAuth\(\)\)/)
  })
})
