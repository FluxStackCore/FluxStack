// Item 5 da auditoria: JWT_SECRET='change-me' e APP_SESSION_SECRET='' passavam
// em produção sem aviso. Em produção o boot deve falhar com erro claro.
import { describe, it, expect, beforeAll } from 'vitest'
import { findInsecureSecrets, assertProductionSecrets } from '@core/utils/production-secrets'

const strong = 'x'.repeat(48)

describe('findInsecureSecrets / assertProductionSecrets', () => {
  it('fora de produção nunca reclama (dev/test seguem funcionando)', () => {
    expect(findInsecureSecrets({ nodeEnv: 'development', jwtSecret: 'change-me', sessionSecret: '' })).toEqual([])
    expect(findInsecureSecrets({ nodeEnv: 'test', jwtSecret: '', sessionSecret: '' })).toEqual([])
    expect(() =>
      assertProductionSecrets({ nodeEnv: 'development', jwtSecret: 'change-me', sessionSecret: '' }),
    ).not.toThrow()
  })

  it('produção: JWT_SECRET default/vazio é erro', () => {
    for (const jwtSecret of ['change-me', '', '   ', undefined]) {
      const issues = findInsecureSecrets({ nodeEnv: 'production', jwtSecret, sessionSecret: strong })
      expect(issues.some((m) => m.includes('JWT_SECRET'))).toBe(true)
    }
  })

  it('produção: APP_SESSION_SECRET vazio é erro', () => {
    const issues = findInsecureSecrets({ nodeEnv: 'production', jwtSecret: strong, sessionSecret: '' })
    expect(issues.some((m) => m.includes('APP_SESSION_SECRET'))).toBe(true)
  })

  it('produção com secrets definidos passa', () => {
    expect(findInsecureSecrets({ nodeEnv: 'production', jwtSecret: strong, sessionSecret: strong })).toEqual([])
    expect(() =>
      assertProductionSecrets({ nodeEnv: 'production', jwtSecret: strong, sessionSecret: strong }),
    ).not.toThrow()
  })

  it('assert lança erro claro listando todas as variáveis', () => {
    expect(() => assertProductionSecrets({ nodeEnv: 'production', jwtSecret: 'change-me', sessionSecret: '' })).toThrow(
      /JWT_SECRET[\s\S]*APP_SESSION_SECRET/,
    )
  })
})

describe('FluxStackFramework.listen() valida secrets em produção', () => {
  let FluxStackFramework: typeof import('@core/framework/server').FluxStackFramework
  beforeAll(async () => {
    ;({ FluxStackFramework } = await import('@core/framework/server'))
  }, 60_000)

  it('falha o boot antes de abrir a porta', async () => {
    const fw = new FluxStackFramework({
      server: { port: 0, host: 'localhost', apiPrefix: '/api', enableRequestLogging: false, showBanner: false } as any,
    } as any)
    const prev = {
      NODE_ENV: process.env.NODE_ENV,
      JWT_SECRET: process.env.JWT_SECRET,
      APP_SESSION_SECRET: process.env.APP_SESSION_SECRET,
    }
    process.env.NODE_ENV = 'production'
    process.env.JWT_SECRET = 'change-me'
    process.env.APP_SESSION_SECRET = ''
    try {
      await expect(fw.listen()).rejects.toThrow(/JWT_SECRET/)
    } finally {
      for (const [k, v] of Object.entries(prev)) {
        if (v === undefined) delete process.env[k]
        else process.env[k] = v
      }
    }
  })
})
