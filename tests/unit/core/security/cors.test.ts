// Item 2 da auditoria: CORS inválido (várias origens num único header, sem
// refletir Origin, vazio virando '*' mesmo com credentials).
import { describe, it, expect, beforeAll } from 'vitest'
import { buildCorsHeaders, type CorsSettings } from '@core/framework/cors'

const base: CorsSettings = {
  origins: ['http://localhost:3000', 'https://app.example.com'],
  methods: ['GET', 'POST'],
  headers: ['Content-Type', 'Authorization'],
  credentials: true,
  maxAge: 600,
}

describe('buildCorsHeaders', () => {
  it('reflete UM único Origin quando está na allowlist + Vary: Origin', () => {
    const h = buildCorsHeaders({ origin: 'https://app.example.com', method: 'GET' }, base)
    expect(h['Access-Control-Allow-Origin']).toBe('https://app.example.com')
    expect(h['Access-Control-Allow-Credentials']).toBe('true')
    expect(h['Vary']).toBe('Origin')
  })

  it('não emite ACAO para origem fora da allowlist', () => {
    const h = buildCorsHeaders({ origin: 'https://evil.example', method: 'GET' }, base)
    expect(h['Access-Control-Allow-Origin']).toBeUndefined()
    expect(h['Access-Control-Allow-Credentials']).toBeUndefined()
    expect(h['Vary']).toBe('Origin')
  })

  it('nunca junta várias origens num header', () => {
    const h = buildCorsHeaders({ origin: 'http://localhost:3000', method: 'GET' }, base)
    expect(h['Access-Control-Allow-Origin']).not.toContain(',')
  })

  it('lista vazia + credentials=true → sem "*" (e sem ACAO)', () => {
    const h = buildCorsHeaders({ origin: 'https://x.example', method: 'GET' }, { ...base, origins: [] })
    expect(h['Access-Control-Allow-Origin']).toBeUndefined()
  })

  it('lista vazia + credentials=false → "*"', () => {
    const h = buildCorsHeaders(
      { origin: 'https://x.example', method: 'GET' },
      { ...base, origins: [], credentials: false },
    )
    expect(h['Access-Control-Allow-Origin']).toBe('*')
    expect(h['Access-Control-Allow-Credentials']).toBeUndefined()
  })

  it('"*" + credentials=true → não reflete origem arbitrária com credenciais', () => {
    const h = buildCorsHeaders({ origin: 'https://x.example', method: 'GET' }, { ...base, origins: ['*'] })
    expect(h['Access-Control-Allow-Origin']).toBe('*')
    expect(h['Access-Control-Allow-Credentials']).toBeUndefined()
  })

  it('preflight: métodos/headers/max-age só no OPTIONS com Access-Control-Request-Method', () => {
    const pre = buildCorsHeaders(
      {
        origin: 'https://app.example.com',
        method: 'OPTIONS',
        requestMethod: 'POST',
      },
      base,
    )
    expect(pre['Access-Control-Allow-Methods']).toBe('GET, POST')
    expect(pre['Access-Control-Allow-Headers']).toBe('Content-Type, Authorization')
    expect(pre['Access-Control-Max-Age']).toBe('600')

    const simple = buildCorsHeaders({ origin: 'https://app.example.com', method: 'GET' }, base)
    expect(simple['Access-Control-Allow-Methods']).toBeUndefined()
  })

  it('preflight com lista de headers vazia ecoa Access-Control-Request-Headers', () => {
    const pre = buildCorsHeaders(
      {
        origin: 'https://app.example.com',
        method: 'OPTIONS',
        requestMethod: 'PUT',
        requestHeaders: 'x-custom',
      },
      { ...base, headers: [] },
    )
    expect(pre['Access-Control-Allow-Headers']).toBe('x-custom')
  })
})

describe('FluxStackFramework CORS + security headers (integração)', () => {
  let FluxStackFramework: typeof import('@core/framework/server').FluxStackFramework
  beforeAll(async () => {
    ;({ FluxStackFramework } = await import('@core/framework/server'))
  }, 60_000)

  function make() {
    const fw = new FluxStackFramework({
      server: { port: 0, host: 'localhost', apiPrefix: '/api', enableRequestLogging: false } as any,
      cors: base as any,
    } as any)
    return fw
  }

  it('reflete Origin permitido numa rota normal', async () => {
    const app = make().getApp()
    app.get('/cors-probe', () => ({ ok: true }))
    const r = await app.handle(
      new Request('http://localhost/cors-probe', { headers: { Origin: 'https://app.example.com' } }),
    )
    expect(r.headers.get('Access-Control-Allow-Origin')).toBe('https://app.example.com')
    expect(r.headers.get('Vary')).toContain('Origin')
  })

  it('preflight OPTIONS responde 204 com os headers de preflight', async () => {
    const app = make().getApp()
    const r = await app.handle(
      new Request('http://localhost/api/users', {
        method: 'OPTIONS',
        headers: { Origin: 'https://app.example.com', 'Access-Control-Request-Method': 'POST' },
      }),
    )
    expect(r.status).toBe(204)
    expect(r.headers.get('Access-Control-Allow-Origin')).toBe('https://app.example.com')
    expect(r.headers.get('Access-Control-Allow-Methods')).toBe('GET, POST')
  })

  it('preflight de origem não permitida não recebe ACAO', async () => {
    const app = make().getApp()
    const r = await app.handle(
      new Request('http://localhost/api/users', {
        method: 'OPTIONS',
        headers: { Origin: 'https://evil.example', 'Access-Control-Request-Method': 'POST' },
      }),
    )
    expect(r.headers.get('Access-Control-Allow-Origin')).toBeNull()
  })

  it('headers de segurança também em respostas tratadas por plugin (onBeforeRoute)', async () => {
    const fw = make()
    fw.use({
      name: 'early-page',
      onBeforeRoute: async (ctx: any) => {
        if (ctx.path === '/early-page') {
          ctx.handled = true
          ctx.response = new Response('<html></html>', { headers: { 'Content-Type': 'text/html' } })
        }
      },
    } as any)
    await fw.start()
    const r = await fw.getApp().handle(new Request('http://localhost/early-page'))
    expect(r.headers.get('X-Content-Type-Options')).toBe('nosniff')
    expect(r.headers.get('X-Frame-Options')).toBe('DENY')
    expect(r.headers.get('Referrer-Policy')).toBe('strict-origin-when-cross-origin')
  })
})
