import { afterEach, describe, expect, it } from 'vitest'
import { Elysia } from 'elysia'
import { requestContextMiddleware, fullErrorHandlingMiddleware } from '@core/utils/errors/middleware'

const ORIGINAL_TRUST_PROXY = process.env.TRUST_PROXY

afterEach(() => {
  if (ORIGINAL_TRUST_PROXY === undefined) delete process.env.TRUST_PROXY
  else process.env.TRUST_PROXY = ORIGINAL_TRUST_PROXY
})

describe('requestContextMiddleware', () => {
  it('não devolve IP nem user-agent nos headers da resposta', async () => {
    const app = new Elysia().use(requestContextMiddleware()).get('/', () => 'ok')
    const res = await app.handle(new Request('http://localhost/', { headers: { 'user-agent': 'vitest-agent' } }))

    expect(res.status).toBe(200)
    expect(res.headers.get('x-internal-ip')).toBeNull()
    expect(res.headers.get('x-internal-user-agent')).toBeNull()
  })

  it('mantém IP e user-agent no contexto interno', async () => {
    process.env.TRUST_PROXY = 'true'
    const app = new Elysia().use(requestContextMiddleware()).get('/', ({ requestContext }) => requestContext)
    const res = await app.handle(
      new Request('http://localhost/', { headers: { 'x-forwarded-for': '203.0.113.7, 10.0.0.1', 'user-agent': 'ua' } }),
    )

    expect(await res.json()).toEqual({ ip: '203.0.113.7', userAgent: 'ua' })
    expect(res.headers.get('x-internal-ip')).toBeNull()
  })

  it('ignora X-Forwarded-For sem TRUST_PROXY', async () => {
    delete process.env.TRUST_PROXY
    const app = new Elysia().use(requestContextMiddleware()).get('/', ({ requestContext }) => requestContext.ip)
    const res = await app.handle(new Request('http://localhost/', { headers: { 'x-forwarded-for': '203.0.113.7' } }))

    expect(await res.text()).toBe('127.0.0.1')
  })

  it('fullErrorHandlingMiddleware também não vaza o IP em respostas de erro', async () => {
    const app = new Elysia()
      .use(
        fullErrorHandlingMiddleware({
          isDevelopment: false,
          logger: { error() {}, warn() {}, info() {}, debug() {} } as never,
        }),
      )
      .get('/boom', () => {
        throw new Error('boom')
      })
    const res = await app.handle(new Request('http://localhost/boom'))

    expect(res.status).toBeGreaterThanOrEqual(400)
    expect(res.headers.get('x-internal-ip')).toBeNull()
  })
})
