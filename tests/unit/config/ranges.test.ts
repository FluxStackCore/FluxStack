// Número fora da faixa no .env: o servidor não inicia, em vez de iniciar com o login quebrado.
import { afterEach, describe, expect, it, vi } from 'vitest'

const load = {
  session: () => import('@config/system/session.config'),
  auth: () => import('@config/system/auth.config'),
  server: () => import('@config/system/server.config'),
  cache: () => import('@config/system/cache.config'),
}

afterEach(() => {
  vi.unstubAllEnvs()
  vi.resetModules()
})

const start = (file: keyof typeof load, variable: string, value: string) => {
  vi.resetModules()
  vi.stubEnv(variable, value)
  return load[file]()
}

describe('valores recusados', () => {
  it.each([
    ['session', 'SESSION_LIFETIME', '0'],
    ['session', 'SESSION_LIFETIME', '-1'],
    ['session', 'SESSION_LIFETIME', '90.5'],
    ['auth', 'AUTH_BCRYPT_ROUNDS', '3'],
    ['auth', 'AUTH_BCRYPT_ROUNDS', '32'],
    ['auth', 'AUTH_TOKEN_TTL', '-1'],
    ['auth', 'AUTH_RATE_LIMIT_MAX_ATTEMPTS', '0'],
    ['auth', 'AUTH_RATE_LIMIT_DECAY_SECONDS', '0'],
    ['auth', 'AUTH_REGISTRATIONS_PER_HOUR', '-1'],
    ['auth', 'AUTH_MAX_SESSIONS_PER_USER', '-1'],
    ['server', 'MAX_REQUEST_BODY_BYTES', '0'],
    ['cache', 'CACHE_MAX_BYTES', '-1'],
    ['server', 'SHUTDOWN_TIMEOUT_MS', '-1'],
    ['server', 'SHUTDOWN_TIMEOUT_MS', '3000000000'],
  ] as const)('%s: %s=%s', async (file, variable, value) => {
    await expect(start(file, variable, value)).rejects.toThrow(`${variable} precisa ser um número inteiro`)
  })
})

describe('valores que têm sentido', () => {
  it.each([
    ['session', 'SESSION_LIFETIME', '1'],
    ['auth', 'AUTH_BCRYPT_ROUNDS', '4'],
    ['auth', 'AUTH_BCRYPT_ROUNDS', '31'],
    ['auth', 'AUTH_TOKEN_TTL', '0'],
    ['auth', 'AUTH_REGISTRATIONS_PER_HOUR', '0'],
    ['auth', 'AUTH_MAX_SESSIONS_PER_USER', '0'],
    ['server', 'SHUTDOWN_TIMEOUT_MS', '0'],
    ['cache', 'CACHE_MAX_BYTES', '0'],
  ] as const)('%s: %s=%s', async (file, variable, value) => {
    await expect(start(file, variable, value)).resolves.toBeDefined()
  })
})
