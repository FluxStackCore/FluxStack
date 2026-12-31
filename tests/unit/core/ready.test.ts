import { Elysia } from 'elysia'
import { afterAll, beforeEach, expect, it, vi } from 'vitest'
import { serverLog } from '@core/utils/server-log'

const errors = vi.spyOn(serverLog, 'error').mockImplementation(() => {})
const warnings = vi.spyOn(serverLog, 'warn').mockImplementation(() => {})
afterAll(() => vi.restoreAllMocks())

/** Um processo recém-ligado: o estado é um por processo, e não por módulo. */
beforeEach(() => {
  delete (globalThis as Record<symbol, unknown>)[Symbol.for('fluxstack.ready')]
  vi.resetModules()
  errors.mockClear()
  warnings.mockClear()
})
async function fresh() {
  const { ready } = await import('@server/ready')
  const { apiRoutes } = await import('@server/routes')
  const app = new Elysia().use(apiRoutes)
  const ask = async (path = '/api/ready') => {
    const response = await app.handle(new Request(`http://localhost${path}`))
    return [response.status, await response.json()] as const
  }
  return { ready, ask }
}

it('responde 200 com o resultado de cada conferência, e também sem nenhuma', async () => {
  const { ready, ask } = await fresh()
  expect(await ask()).toEqual([200, { status: 'ready', checks: {} }])
  ready.check('banco', () => 1)
  ready.check('cache', async () => {})
  expect(await ask()).toEqual([200, { status: 'ready', checks: { banco: 'ok', cache: 'ok' } }])
})

it('uma que lança, rejeita ou demora: 503 sem o motivo, que vai para o log uma vez', async () => {
  const { ready, ask } = await fresh()
  let broken = true
  ready.check('certa', () => 1)
  ready.check('lança', () => {
    if (broken) throw new Error('senha-do-banco')
  })
  ready.check('rejeita', async () => {
    if (broken) throw new Error('recusou')
  })
  ready.check('demora', () => (broken ? new Promise(() => {}) : 1), { timeout: 30 })
  const [status, body] = await ask()
  expect(status).toBe(503)
  expect(body).toEqual({
    success: false,
    error: 'NotReady',
    checks: { certa: 'ok', lança: 'failed', rejeita: 'failed', demora: 'failed' },
  })
  await ask()
  expect(errors).toHaveBeenCalledTimes(3)
  expect(String(errors.mock.calls)).toContain('senha-do-banco')
  expect((await ask('/api/health'))[0]).toBe(200)

  broken = false
  expect((await ask())[0]).toBe(200)
  expect(warnings).toHaveBeenCalledTimes(3)
})

it('muitas consultas ao mesmo tempo fazem uma conferência só', async () => {
  const { ready, ask } = await fresh()
  const query = vi.fn(async () => {})
  ready.check('banco', query)
  await Promise.all(Array.from({ length: 20 }, () => ask()))
  expect(query).toHaveBeenCalledTimes(1)
  await ask()
  expect(query).toHaveBeenCalledTimes(2)
})

it('503 depois que o desligamento começa', async () => {
  const { ready, ask } = await fresh()
  ready.check('banco', () => 1)
  ready.stopping()
  expect(await ask()).toEqual([503, { success: false, error: 'NotReady', checks: {} }])
})
