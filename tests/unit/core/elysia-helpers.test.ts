// Os helpers de middleware precisam agir nas rotas de quem dá `.use()` neles.
import { describe, it, expect } from 'vitest'
import { Elysia } from 'elysia'
import {
  composeMiddleware,
  createDerive,
  createGuard,
  createMiddleware,
  createRateLimit,
} from '@core/server/middleware'

const get = (path: string) => new Request(`http://localhost${path}`)
const setStatus = (set: unknown, status: number) => {
  ;(set as { status: number }).status = status
}
const deny = (name: string, status = 403) =>
  createGuard({
    name,
    check: () => false,
    onFail: (set) => {
      setStatus(set, status)
      return 'negado'
    },
  })
const limit = (name: string) => createRateLimit({ name, maxRequests: 1, windowMs: 60_000, keyGenerator: () => 'k' })

describe('helpers de middleware', () => {
  it('createMiddleware bloqueia', async () => {
    const app = new Elysia()
      .use(
        createMiddleware({
          name: 'm',
          handler: ({ set }) => {
            set.status = 401
            return 'negado'
          },
        }),
      )
      .get('/x', () => 'ok')
    expect((await app.handle(get('/x'))).status).toBe(401)
  })

  it('createDerive e nonBlocking acrescentam dados ao contexto', async () => {
    const app = new Elysia()
      .use(createDerive({ name: 'd', derive: () => ({ a: 1 }) }))
      .use(createMiddleware({ name: 'n', nonBlocking: true, handler: () => ({ b: 2 }) }))
      .get('/x', ({ a, b }) => ({ a, b }))
    expect(await (await app.handle(get('/x'))).json()).toEqual({ a: 1, b: 2 })
  })

  it('createGuard bloqueia só as rotas de quem o usa', async () => {
    const app = new Elysia()
      .group('/a', (g) => g.use(deny('g')).get('/x', () => 'ok'))
      .group('/b', (g) => g.use(deny('g')).get('/x', () => 'ok'))
      .get('/livre', () => 'ok')
    expect((await app.handle(get('/a/x'))).status).toBe(403)
    expect((await app.handle(get('/b/x'))).status).toBe(403)
    expect((await app.handle(get('/livre'))).status).toBe(200)
  })

  it('createRateLimit responde 429', async () => {
    const app = new Elysia().use(limit('r')).get('/x', () => 'ok')
    expect((await app.handle(get('/x'))).status).toBe(200)
    expect((await app.handle(get('/x'))).status).toBe(429)
  })

  it('composeMiddleware aplica todos, na ordem', async () => {
    const app = new Elysia()
      .use(composeMiddleware({ name: 'c', middlewares: [limit('c1'), deny('c2')] }))
      .get('/x', () => 'ok')
    expect((await app.handle(get('/x'))).status).toBe(403)
    expect((await app.handle(get('/x'))).status).toBe(429)
  })
})
