// Todo erro que sai da API tem o mesmo formato: `{ success: false, error, message? }`, em JSON.
import '../../unit/app/auth/setup'
import { Elysia, NotFoundError as ElysiaNotFound, t } from 'elysia'
import { afterAll, beforeAll, expect, it, vi } from 'vitest'
import { mkdtempSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { initAuth } from '@server/auth'
import { authRoutes } from '@server/routes/auth.routes'
import { FluxStackFramework } from '@core/framework/server'
import { createStaticFallback } from '@core/plugins/built-in/vite'
import { NotFoundError } from '@core/utils/errors'
import { serverLog } from '@core/utils/server-log'

const framework = new FluxStackFramework()
const send = (path: string, init?: RequestInit) =>
  framework.getApp().handle(new Request(`http://localhost${path}`, init))
const post = (path: string, body: string, headers = {}) =>
  send(path, { method: 'POST', body, headers: { 'content-type': 'application/json', ...headers } })

beforeAll(async () => {
  vi.spyOn(serverLog, 'error').mockImplementation(() => {})
  initAuth()
  framework.use({
    name: 'exige-token',
    onRequestValidation: (context) => {
      if (!context.request.headers.has('x-sem-token')) return
      context.isValid = false
      context.errors.push({ field: 'csrf', message: 'Falta o token CSRF', code: 'CSRF_MISSING' })
    },
  })
  framework.routes(
    new Elysia()
      .get('/api/usuario', () => {
        throw new NotFoundError('User', { id: 7 })
      })
      .get('/api/produto', () => {
        throw new ElysiaNotFound('Produto esgotado')
      })
      .get('/api/quebra', () => {
        throw new Error('banco caiu')
      })
      .post('/api/nota', ({ body }) => body, { body: t.Object({ texto: t.String() }) })
      .group('/api', (app) => app.use(authRoutes)),
  )
  await framework.start()
})
afterAll(() => vi.restoreAllMocks())

const cases: Array<[string, number, () => Promise<Response>, Record<string, unknown>]> = [
  ['rota que não existe', 404, () => send('/api/nada'), { error: 'NOT_FOUND', message: 'Esta rota não existe' }],
  ['NotFoundError do Elysia, com texto', 404, () => send('/api/produto'), { message: 'Produto esgotado' }],
  [
    'JSON malformado',
    400,
    () => post('/api/nota', '{"texto":'),
    { error: 'PARSE', message: 'O corpo do pedido não é um JSON válido' },
  ],
  ['FluxStackError', 404, () => send('/api/usuario'), { error: 'NOT_FOUND' }],
  ['`throw` comum', 500, () => send('/api/quebra'), { error: 'INTERNAL_SERVER_ERROR' }],
  ['entrada fora do schema', 422, () => post('/api/nota', '{}'), { type: 'validation' }],
  [
    'recusa de um plugin (CSRF)',
    400,
    () => post('/api/nota', '{"texto":"oi"}', { 'x-sem-token': '1' }),
    {
      error: 'CSRF_MISSING',
      message: 'Falta o token CSRF',
      errors: [{ field: 'csrf', message: 'Falta o token CSRF', code: 'CSRF_MISSING' }],
    },
  ],
  ['sem login', 401, () => send('/api/auth/me'), {}],
  [
    'tentativas demais',
    429,
    async () => {
      const login = () => post('/api/auth/login', '{"email":"a@x.com","password":"errada123"}')
      for (let n = 0; n < 5; n++) await login()
      return login()
    },
    {},
  ],
]

it.each(cases)('%s: %i com o formato da API', async (_name, status, ask, expected) => {
  const response = await ask()
  expect(response.status).toBe(status)
  const text = await response.text()
  expect(response.headers.get('content-type'), text).toMatch(/^application\/json/)
  const body = JSON.parse(text)
  expect(body).toMatchObject({ success: false, error: expect.any(String), ...expected })
})

// A compactação, ligada em produção, é um gancho destes. O Elysia, sem rota que atenda, trocava a resposta por nada.
it('com um gancho `mapResponse` que não devolve nada, o erro continua com corpo', async () => {
  const own = new FluxStackFramework()
  own.getApp().mapResponse(() => undefined)
  own.getApp().onRequest(({ request }) => {
    if (request.url.endsWith('/quebra')) throw new Error('antes da rota')
  })
  for (const [path, status, error] of [
    ['/api/nada', 404, 'NOT_FOUND'],
    ['/quebra', 500, 'INTERNAL_SERVER_ERROR'],
  ] as const) {
    const response = await own.getApp().handle(new Request(`http://localhost${path}`))
    expect(response.status, path).toBe(status)
    expect(JSON.parse((await response.text()) || '{}'), path).toMatchObject({ success: false, error })
  }
})

it('modo SPA: endereço de página recebe o index.html; da API, o erro em JSON', async () => {
  vi.stubGlobal('Bun', {
    gc() {},
    file: (path: string) => Object.assign(new Blob(['<div id="root">']), { name: path }),
  })
  const dir = mkdtempSync(join(tmpdir(), 'flux-spa-'))
  writeFileSync(join(dir, 'index.html'), '<div id="root">')
  try {
    const spa = new FluxStackFramework()
    spa.getApp().all('*', createStaticFallback(dir))
    const get = (path: string) => spa.getApp().handle(new Request(`http://localhost${path}`))
    const page = await get('/nao-existe')
    expect([page.status, await page.text()]).toEqual([200, '<div id="root">'])
    const api = await get('/api/nada')
    expect([api.status, await api.json()]).toEqual([
      404,
      { success: false, error: 'NOT_FOUND', message: 'Esta rota não existe' },
    ])
  } finally {
    vi.unstubAllGlobals()
    rmSync(dir, { recursive: true, force: true })
  }
})
