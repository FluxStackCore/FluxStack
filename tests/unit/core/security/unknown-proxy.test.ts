import { afterEach, expect, it, vi } from 'vitest'
import { resolveClientIP } from '@core/utils/client-ip'
import { serverLog } from '@core/utils/server-log'

const { NODE_ENV } = process.env
afterEach(() => {
  process.env.NODE_ENV = NODE_ENV
  vi.restoreAllMocks()
})

it('proxy não declarado: avisa uma vez, só em produção e só com o cabeçalho', () => {
  const warn = vi.spyOn(serverLog, 'warn').mockImplementation(() => {})
  const visit = (trustProxy: number, headers: Record<string, string> = { 'x-forwarded-for': '203.0.113.7' }) =>
    resolveClientIP(new Request('http://x/', { headers }), { trustProxy, socketAddress: '172.18.0.2' })
  visit(0)
  process.env.NODE_ENV = 'production'
  visit(0, {})
  expect(visit(1)).toBe('203.0.113.7')
  expect(warn).not.toHaveBeenCalled()
  expect(visit(0)).toBe('172.18.0.2')
  visit(0)
  expect(warn).toHaveBeenCalledTimes(1)
  expect(warn.mock.calls[0]?.[0]).toContain('TRUST_PROXY=true')
})
