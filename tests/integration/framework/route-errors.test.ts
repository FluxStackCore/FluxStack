// O status certo para o que a rota lança, e o que é falha do servidor não passa por erro de quem pediu.
import { Elysia, status, t } from 'elysia'
import { beforeAll, beforeEach, expect, it, vi } from 'vitest'
import { FluxStackFramework } from '@core/framework/server'
import { onError } from '@core/server/monitoring'
import { FluxStackError, ForbiddenError, NotFoundError } from '@core/utils/errors'
import { serverLog } from '@core/utils/server-log'

class Chaleira extends Error {
  toResponse() {
    return Response.json({ success: false, error: 'chaleira' }, { status: 418 })
  }
}

const framework = new FluxStackFramework()
const send = (path: string, init?: RequestInit) =>
  framework.getApp().handle(new Request(`http://localhost${path}`, init))
const seen: string[] = []

beforeAll(() => {
  framework.routes(
    new Elysia()
      .get('/proibido', () => {
        throw status(403, { success: false, error: 'Sem permissão' })
      })
      .onRequest(({ request }) => {
        if (request.url.endsWith('/bloqueado')) throw new ForbiddenError('interno-7', { id: 'interno-7' })
      })
      .get('/bloqueado', () => 'não devia chegar aqui')
      .get('/chaleira', () => {
        throw new Chaleira('x')
      })
      .get('/usuario', () => {
        throw new NotFoundError('User', { id: 'interno-7' })
      })
      .get('/codigo/:code', ({ params }) => {
        throw new FluxStackError('detalhe', params.code, 409, { id: 'interno-7' }, {}, true, 'Já existe')
      })
      .get('/biblioteca/:code', ({ params }) => {
        throw Object.assign(new Error('interno-7'), { code: params.code })
      })
      .get('/texto', () => {
        throw 'interno-7'
      })
      .get('/resposta', () => {
        throw new Response('sem café', { status: 418, headers: { 'X-Motivo': 'chaleira' } })
      })
      .get('/nada', async () => {
        await Promise.reject()
      })
      .post('/foto', () => 'ok', { body: t.Object({ foto: t.File({ type: 'image/*' }) }) })
      .get('/fora-do-schema', () => ({ nome: 42 as unknown as string, senha: 'segredo-123' }), {
        response: t.Object({ nome: t.String() }),
      }),
  )
  onError((error) => void seen.push((error as Error).message))
})
beforeEach(() => void (seen.length = 0))

it('`throw status()` responde com o status e o corpo pedidos, e não conta como falha do servidor', async () => {
  const response = await send('/proibido')
  expect(response.status).toBe(403)
  expect(await response.json()).toEqual({ success: false, error: 'Sem permissão' })
  expect(seen).toEqual([])
})

it('FluxStackError lançado num `onRequest` do app sai com o status e o formato dele', async () => {
  const response = await send('/bloqueado')
  expect(response.status).toBe(403)
  const text = await response.text()
  expect(JSON.parse(text)).toMatchObject({ success: false, error: 'FORBIDDEN' })
  expect(text).not.toContain('interno-7')
})

const ELYSIA_CODES = ['NOT_FOUND', 'PARSE', 'VALIDATION', 'INVALID_FILE_TYPE', 'INVALID_COOKIE_SIGNATURE', 'UNKNOWN']

it('NotFoundError é 404, sem os detalhes internos', async () => {
  const response = await send('/usuario')
  expect(response.status).toBe(404)
  const text = await response.text()
  expect(JSON.parse(text)).toMatchObject({ error: 'NOT_FOUND' })
  expect(text).not.toContain('interno-7')
  expect(seen).toEqual([])
})

it.each(ELYSIA_CODES)(
  'FluxStackError com o código %s, que o Elysia também usa, mantém o próprio status',
  async (code) => {
    const response = await send(`/codigo/${code}`)
    expect(response.status).toBe(409)
    expect(await response.json()).toMatchObject({ error: code, message: 'Já existe' })
  },
)

it.each(ELYSIA_CODES)('erro de uma biblioteca com o código %s é falha do servidor, com aviso', async (code) => {
  const log = vi.spyOn(serverLog, 'error').mockImplementation(() => {})
  const response = await send(`/biblioteca/${code}`)
  expect(response.status).toBe(500)
  expect(await response.json()).toMatchObject({ error: 'INTERNAL_SERVER_ERROR' })
  expect(seen).toEqual(['interno-7'])
  log.mockRestore()
})

it('lançar um texto é 500, sem mostrá-lo em produção', async () => {
  const log = vi.spyOn(serverLog, 'error').mockImplementation(() => {})
  const response = await send('/texto')
  expect(response.status).toBe(500)
  expect(await response.text()).not.toContain('interno-7')
  expect(log).toHaveBeenCalledOnce()
  log.mockRestore()
})

it('erro com `toResponse()` responde o que ele diz', async () => {
  const response = await send('/chaleira')
  expect(response.status).toBe(418)
  expect(await response.json()).toEqual({ success: false, error: 'chaleira' })
  expect(seen).toEqual([])
})

it('lançar uma `Response` responde com ela, e não conta como falha do servidor', async () => {
  const response = await send('/resposta')
  expect([response.status, response.headers.get('X-Motivo'), await response.text()]).toEqual([
    418,
    'chaleira',
    'sem café',
  ])
  expect(seen).toEqual([])
})

// O tratamento de erros do Elysia quebra com `null` e `undefined`: o pedido saía do servidor sem log nem aviso.
it('rejeitar sem motivo é 500 no formato dos outros, com aviso', async () => {
  const log = vi.spyOn(serverLog, 'error').mockImplementation(() => {})
  const response = await send('/nada')
  expect(response.status).toBe(500)
  expect(await response.json()).toMatchObject({ success: false, error: 'INTERNAL_SERVER_ERROR' })
  expect(seen).toHaveLength(1)
  log.mockRestore()
})

it('arquivo que não é do tipo que o nome diz: 422 com o campo', async () => {
  const body = new FormData()
  body.set('foto', new File(['isto é texto'], 'foto.png', { type: 'image/png' }))
  const response = await send('/foto', { method: 'POST', body })
  expect(response.status).toBe(422)
  expect(await response.json()).toMatchObject({ success: false, type: 'validation', on: 'body', property: '/foto' })
  expect(seen).toEqual([])
})

it('rota que devolve algo fora do schema: 500, com aviso e sem o valor no log', async () => {
  const log = vi.spyOn(serverLog, 'error').mockImplementation(() => {})
  const response = await send('/fora-do-schema')
  expect(response.status).toBe(500)
  expect(await response.json()).toMatchObject({ error: 'INTERNAL_SERVER_ERROR' })
  expect(seen).toHaveLength(1)
  expect(seen[0]).toContain('nome: precisa ser um texto')
  expect(JSON.stringify([seen, log.mock.calls])).not.toMatch(/\b42\b(?!:)|segredo-123/)
  log.mockRestore()
})
