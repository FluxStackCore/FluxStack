// Caminho de cada requisição no FluxStackFramework (otimização 2026-09-26):
// cache de hooks, contexto sob demanda, corpo sob demanda, sem vazamento de
// timing nem header interno, e o comportamento dos hooks preservado.
import { describe, it, expect, beforeAll, vi } from 'vitest'
import { t } from 'elysia'
import type { Plugin } from '@core/plugins'

type Framework = import('@core/framework/server').FluxStackFramework
let FluxStackFramework: typeof import('@core/framework/server').FluxStackFramework

beforeAll(async () => {
  ;({ FluxStackFramework } = await import('@core/framework/server'))
}, 60_000)

function make(): Framework {
  return new FluxStackFramework({
    server: { port: 0, host: 'localhost', apiPrefix: '/api', enableRequestLogging: false },
  } as ConstructorParameters<typeof FluxStackFramework>[0])
}

function plugin(name: string, hooks: Partial<Plugin>): Plugin {
  return { name, version: '1.0.0', ...hooks } as Plugin
}

describe('FluxStackFramework — caminho da requisição', () => {
  it('não expõe o header interno x-request-timing-key', async () => {
    const fw = make()
    fw.getApp().get('/p', () => ({ ok: true }))
    const r = await fw.getApp().handle(new Request('http://localhost/p'))
    expect(r.headers.get('x-request-timing-key')).toBeNull()
  })

  it('hooks de resposta recebem o status que a rota devolveu', async () => {
    const fw = make()
    const seen: number[] = []
    fw.use(plugin('status', { onResponse: ({ statusCode }) => void seen.push(statusCode) }))
    fw.getApp()
      .get('/recusada', ({ status }) => status(422, { success: false }))
      .get('/pelo-nome', ({ set }) => {
        set.status = 'Not Found'
        return 'x'
      })
      .get('/ok', () => 'ok')
    for (const path of ['recusada', 'pelo-nome', 'ok'])
      await fw.getApp().handle(new Request(`http://localhost/${path}`))
    expect(seen).toEqual([422, 404, 200])
  })

  it('plugin registrado depois da 1ª requisição passa a receber hooks (cache invalidado)', async () => {
    const fw = make()
    fw.getApp().get('/p', () => 'ok')
    await fw.getApp().handle(new Request('http://localhost/p'))
    const seen: string[] = []
    fw.use(
      plugin('late', {
        onRequest: (ctx) => {
          seen.push(ctx.path)
        },
      }),
    )
    await fw.getApp().handle(new Request('http://localhost/p'))
    expect(seen).toEqual(['/p'])
  })

  it('headers e query só existem quando lidos, mas funcionam', async () => {
    const fw = make()
    let got: { ua?: string; q?: string } = {}
    fw.use(
      plugin('reader', {
        onRequest: (ctx) => {
          got = { ua: ctx.headers['user-agent'], q: ctx.query.q }
        },
      }),
    )
    fw.getApp().get('/p', () => 'ok')
    await fw.getApp().handle(new Request('http://localhost/p?q=abc', { headers: { 'user-agent': 'teste' } }))
    expect(got).toEqual({ ua: 'teste', q: 'abc' })
  })

  it('readBody() lê o JSON sob demanda e a rota ainda recebe o corpo', async () => {
    const fw = make()
    let fromHook: unknown
    fw.use(
      plugin('validator', {
        onRequestValidation: async (ctx) => {
          fromHook = await ctx.readBody?.()
        },
      }),
    )
    fw.getApp().post('/p', ({ body }) => ({ echo: body }))
    const r = await fw.getApp().handle(
      new Request('http://localhost/p', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: '{"a":1}',
      }),
    )
    expect(fromHook).toEqual({ a: 1 })
    expect(await r.json()).toEqual({ echo: { a: 1 } })
  })

  it('context.body só é preenchido quando algum plugin declara requestBody: true', async () => {
    const post = () =>
      new Request('http://localhost/p', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: '{"b":2}',
      })

    const lazy = make()
    let lazyBody: unknown = 'não chamado'
    lazy.use(
      plugin('p1', {
        onRequest: (ctx) => {
          lazyBody = ctx.body
        },
      }),
    )
    lazy.getApp().post('/p', () => 'ok')
    await lazy.getApp().handle(post())
    expect(lazyBody).toBeUndefined()

    const eager = make()
    let eagerBody: unknown
    eager.use(
      plugin('p2', {
        requestBody: true,
        onRequest: (ctx) => {
          eagerBody = ctx.body
        },
      } as Partial<Plugin>),
    )
    eager.getApp().post('/p', () => 'ok')
    await eager.getApp().handle(post())
    expect(eagerBody).toEqual({ b: 2 })
  })

  it('onRequestValidation reprovando devolve 400 com os erros', async () => {
    const fw = make()
    fw.use(
      plugin('v', {
        onRequestValidation: (ctx) => {
          const v = ctx as typeof ctx & {
            isValid: boolean
            errors: Array<{ field: string; message: string; code: string }>
          }
          v.isValid = false
          v.errors.push({ field: 'x', message: 'inválido', code: 'BAD' })
        },
      }),
    )
    fw.getApp().get('/p', () => 'ok')
    const r = await fw.getApp().handle(new Request('http://localhost/p'))
    expect(r.status).toBe(400)
    expect(await r.json()).toEqual({
      success: false,
      error: 'BAD',
      message: 'inválido',
      errors: [{ field: 'x', message: 'inválido', code: 'BAD' }],
    })
  })

  it('onBeforeRoute pode responder antes da rota', async () => {
    const fw = make()
    fw.use(
      plugin('early', {
        onBeforeRoute: (ctx) => {
          ctx.handled = true
          ctx.response = new Response('do plugin', { status: 201 })
        },
      }),
    )
    fw.getApp().get('/p', () => 'da rota')
    const r = await fw.getApp().handle(new Request('http://localhost/p'))
    expect(r.status).toBe(201)
    expect(await r.text()).toBe('do plugin')
  })

  it('hook que lança não derruba a requisição nem os outros plugins', async () => {
    const fw = make()
    const order: string[] = []
    fw.use(
      plugin('quebra', {
        onRequest: () => {
          order.push('quebra')
          throw new Error('boom')
        },
      }),
    )
    fw.use(
      plugin('segue', {
        onRequest: () => {
          order.push('segue')
        },
      }),
    )
    fw.getApp().get('/p', () => 'ok')
    const r = await fw.getApp().handle(new Request('http://localhost/p'))
    expect(r.status).toBe(200)
    expect(order).toEqual(['quebra', 'segue'])
  })

  it('onResponse recebe statusCode e duration', async () => {
    const fw = make()
    let info: { status?: number; duration?: number } = {}
    fw.use(
      plugin('metrics', {
        onResponse: (ctx) => {
          info = { status: ctx.statusCode, duration: ctx.duration }
        },
      }),
    )
    fw.getApp().get('/p', ({ set }) => {
      set.status = 202
      return 'ok'
    })
    await fw.getApp().handle(new Request('http://localhost/p'))
    expect(info.status).toBe(202)
    expect(typeof info.duration).toBe('number')
  })

  it('sem nenhum plugin de hook, a resposta da rota passa intacta', async () => {
    const fw = make()
    fw.getApp().get('/p', () => ({ n: 1 }))
    const r = await fw.getApp().handle(new Request('http://localhost/p'))
    expect(await r.json()).toEqual({ n: 1 })
  })

  it('envio dos Live Components por HTTP não depende do token CSRF; sem sessão ou em outra rota, sim', async () => {
    const fw = make()
    fw.use(
      plugin('csrf-protection', {
        onRequestValidation: (ctx) => {
          const v = ctx as typeof ctx & {
            isValid: boolean
            errors: Array<Record<'field' | 'message' | 'code', string>>
          }
          v.isValid = false
          v.errors.push({ field: 'csrf', message: 'faltou', code: 'CSRF_TOKEN_MISSING' })
        },
      }),
    )
    const live = ['/api/live/sse/send', '/api/live/http/send', '/api/live/http/close']
    for (const path of [...live, '/api/live/rooms', '/api/users']) fw.getApp().post(path, () => 'ok')
    const post = async (path: string, headers: Record<string, string> = {}) =>
      (await fw.getApp().handle(new Request(`http://localhost${path}`, { method: 'POST', headers }))).status

    const session = { 'x-live-session': 'token' }
    for (const path of live) {
      expect([path, await post(path, session)]).toEqual([path, 200])
      expect([path, await post(path)]).toEqual([path, 400])
    }
    expect(await post('/api/live/rooms', session)).toBe(400)
    expect(await post('/api/users', session)).toBe(400)

    // Webhook com token: não há cookie que outro site possa aproveitar.
    expect(await post('/api/users', { authorization: 'Bearer x' })).toBe(200)
    expect(await post('/api/users', { authorization: 'Bearer x', cookie: 'sessao=1' })).toBe(400)
    expect(await post('/api/users', { authorization: 'Basic x' })).toBe(400)
  })

  it('originVerified dispensa só o erro de CSRF; as outras validações continuam', async () => {
    const status = async (field: string, verified: boolean) => {
      const fw = make()
      fw.use(
        plugin('v', {
          onRequest: (ctx) => {
            if (verified) Object.assign(ctx, { originVerified: true })
          },
          onRequestValidation: (ctx) => {
            ctx.isValid = false
            ctx.errors.push({ field, message: 'não', code: 'X' })
          },
        }),
      )
      fw.getApp().post('/p', () => 'ok')
      return (await fw.getApp().handle(new Request('http://localhost/p', { method: 'POST' }))).status
    }
    expect(await status('csrf', false)).toBe(400)
    expect(await status('csrf', true)).toBe(200)
    expect(await status('assinatura', true)).toBe(400)
  })

  it('onResponse recebe startTime do início da requisição', async () => {
    const fw = make()
    let age = 0
    fw.use(
      plugin('tempo', {
        onResponse: (ctx) => {
          age = Date.now() - ctx.startTime
        },
      }),
    )
    fw.getApp().get('/p', () => new Promise((resolve) => setTimeout(() => resolve('ok'), 60)))
    await fw.getApp().handle(new Request('http://localhost/p'))
    expect(age).toBeGreaterThanOrEqual(50)
  })

  it('o log de requisições inclui páginas, recusas e erros, uma vez cada', async () => {
    const { logger } = await import('@core/utils/logger')
    const log = vi.spyOn(logger, 'request').mockImplementation(() => {})
    const fw = new FluxStackFramework({
      server: { port: 0, host: 'localhost', apiPrefix: '/api', enableRequestLogging: true },
    } as ConstructorParameters<typeof FluxStackFramework>[0])
    fw.use(
      plugin('paginas', {
        onBeforeRoute: (ctx) => {
          if (ctx.path !== '/pagina' && ctx.path !== '/src/a.ts') return
          ctx.handled = true
          ctx.response = new Response('ok')
        },
        onRequestValidation: (ctx) => {
          if (ctx.path !== '/recusada') return
          ctx.isValid = false
          ctx.errors.push({ field: 'x', message: 'não', code: 'X' })
        },
      }),
    )
    fw.getApp()
      .get('/ok', () => 'ok')
      .get('/quebra', () => {
        throw new Error('quebrou')
      })
      .get('/numero/:id', () => 'ok', { params: t.Object({ id: t.Numeric() }) })
    for (const path of ['/ok', '/pagina', '/recusada', '/quebra', '/numero/abc', '/nada', '/src/a.ts']) {
      await fw.getApp().handle(new Request(`http://localhost${path}`))
    }
    const seen = log.mock.calls.map(([, path, status]) => [path, status])
    log.mockRestore()
    expect(seen).toEqual([
      ['/ok', 200],
      ['/pagina', 200],
      ['/recusada', 400],
      ['/quebra', 500],
      ['/numero/abc', 422],
      ['/nada', 404],
    ])
  })
})
