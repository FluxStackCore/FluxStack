// Item 6 da auditoria: rate limit / logs confiavam em X-Forwarded-For sempre
// (qualquer cliente forjava o IP e burlava o rate limit de login).
import { describe, it, expect, beforeAll } from 'vitest'
import { resolveClientIP, isTrustProxyEnabled, trustedProxyHops } from '@core/utils/client-ip'

const req = (headers: Record<string, string> = {}) => new Request('http://localhost/x', { headers })

describe('isTrustProxyEnabled', () => {
  it('default false', () => {
    expect(isTrustProxyEnabled({})).toBe(false)
  })
  it('TRUST_PROXY=true liga (APP_TRUST_PROXY aceito como alias)', () => {
    expect(isTrustProxyEnabled({ TRUST_PROXY: 'true' })).toBe(true)
    expect(isTrustProxyEnabled({ TRUST_PROXY: '1' })).toBe(true)
    expect(trustedProxyHops({ TRUST_PROXY: '2' })).toBe(2)
    expect(trustedProxyHops({ TRUST_PROXY: '0' })).toBe(0)
    expect(isTrustProxyEnabled({ APP_TRUST_PROXY: 'true' })).toBe(true)
    expect(isTrustProxyEnabled({ TRUST_PROXY: 'false', APP_TRUST_PROXY: 'true' })).toBe(false)
  })
})

describe('resolveClientIP', () => {
  const spoofed = { 'x-forwarded-for': '6.6.6.6, 10.0.0.1', 'x-real-ip': '7.7.7.7', 'cf-connecting-ip': '8.8.8.8' }

  it('trustProxy=false: ignora XFF/X-Real-IP/CF e usa o IP do socket', () => {
    expect(resolveClientIP(req(spoofed), { trustProxy: false, socketAddress: '203.0.113.9' })).toBe('203.0.113.9')
  })

  it('trustProxy=false sem socket: fallback 127.0.0.1 (nunca o header)', () => {
    expect(resolveClientIP(req(spoofed), { trustProxy: false })).toBe('127.0.0.1')
  })

  it('um proxy: vale o último IP, que ele acrescentou; os de antes o cliente inventa', () => {
    const ip = (value: string, trustProxy: boolean | number) =>
      resolveClientIP(req({ 'x-forwarded-for': value }), { trustProxy, socketAddress: '10.0.0.2' })
    expect(ip('203.0.113.7', true)).toBe('203.0.113.7')
    expect(ip('6.6.6.6, 203.0.113.7', true)).toBe('203.0.113.7')
    expect(ip('6.6.6.6, 203.0.113.7, 172.16.0.1', 2)).toBe('203.0.113.7')
    expect(ip('203.0.113.7', 2)).toBe('203.0.113.7') // menos entradas que proxies: a mais antiga
    expect(ip('6.6.6.6, unknown', true)).toBe('10.0.0.2')
  })

  it('trustProxy=true sem headers: cai no socket', () => {
    expect(resolveClientIP(req(), { trustProxy: true, socketAddress: '10.0.0.2' })).toBe('10.0.0.2')
  })
})

describe('auth middleware usa resolveClientIP', () => {
  let getRequestIP: (ctx: any) => string
  beforeAll(async () => {
    ;({ getRequestIP } = await import('@app/server/auth/middleware'))
  }, 60_000)

  it('não confia em XFF por padrão (TRUST_PROXY ausente)', () => {
    const prev = process.env.TRUST_PROXY
    delete process.env.TRUST_PROXY
    try {
      const request = req({ 'x-forwarded-for': '6.6.6.6' })
      const ip = getRequestIP({ request, server: { requestIP: () => ({ address: '198.51.100.1' }) } })
      expect(ip).toBe('198.51.100.1')
    } finally {
      if (prev !== undefined) process.env.TRUST_PROXY = prev
    }
  })

  it('confia em XFF com TRUST_PROXY=true', () => {
    const prev = process.env.TRUST_PROXY
    process.env.TRUST_PROXY = 'true'
    try {
      const request = req({ 'x-forwarded-for': '6.6.6.6' })
      expect(getRequestIP({ request, server: { requestIP: () => ({ address: '198.51.100.1' }) } })).toBe('6.6.6.6')
    } finally {
      if (prev === undefined) delete process.env.TRUST_PROXY
      else process.env.TRUST_PROXY = prev
    }
  })

  it('ignora o que não é IP e aceita IPv6 e porta', () => {
    const ip = (value: string) =>
      resolveClientIP(req({ 'x-forwarded-for': value }), { trustProxy: true, socketAddress: '10.0.0.9' })
    expect(ip('10.0.0.1, 6.6.6.6:4321')).toBe('6.6.6.6')
    expect(ip('[2001:db8::1]:443')).toBe('2001:db8::1')
    expect(ip('2001:db8::1')).toBe('2001:db8::1')
    for (const bad of ['unknown', 'x [ERROR] linha falsa', '999.1.1.1']) expect(ip(bad), bad).toBe('10.0.0.9')
  })
})
