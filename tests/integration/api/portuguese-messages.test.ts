// O que a API responde é lido por quem visita o site: em português. O código (`error: 'NOT_FOUND'`) é que não muda.
import '../../unit/app/auth/setup'
import { Elysia, t } from 'elysia'
import { afterAll, beforeAll, expect, it, vi } from 'vitest'
import { initAuth } from '@server/auth'
import { classifyAuthError, MailUnavailableError } from '@server/auth/errors'
import { authRoutes } from '@server/routes/auth.routes'
import { FluxStackFramework } from '@core/framework/server'
import { fileTypeResponse } from '@core/framework/validation-error'
import { createErrorFromCode, ERROR_CODES, getErrorMessage } from '@core/utils/errors'
import { serverLog } from '@core/utils/server-log'

// Palavras comuns do inglês que não existem em português.
const ENGLISH =
  /\b(the|is|are|was|not|you|your|must|please|with|for|failed|found|missing|invalid|required|error|expired|already|unknown|unavailable|occurred|many|try|again|wrong|forbidden|denied|logged|file|route|request|body)\b/i

const framework = new FluxStackFramework()
const send = (path: string, init?: RequestInit) =>
  framework.getApp().handle(new Request(`http://localhost${path}`, init))
const post = (path: string, body: string) =>
  send(path, { method: 'POST', body, headers: { 'content-type': 'application/json' } })

beforeAll(async () => {
  vi.spyOn(serverLog, 'error').mockImplementation(() => {})
  initAuth()
  framework.routes(
    new Elysia()
      .get('/api/quebra', () => {
        throw new Error('banco caiu')
      })
      .post('/api/nota', ({ body }) => body, { body: t.Object({ texto: t.String() }) })
      .post('/api/ficha', ({ body }) => body, {
        body: t.Object({
          texto: t.String(),
          nome: t.Optional(t.String({ minLength: 1 })),
          email: t.Optional(t.String({ format: 'email' })),
          idade: t.Optional(t.Number({ maximum: 120 })),
          cor: t.Optional(t.Union([t.Literal('azul'), t.Literal('verde')])),
          itens: t.Optional(t.Array(t.Object({ id: t.Number() }))),
        }),
      })
      .group('/api', (app) => app.use(authRoutes)),
  )
  await framework.start()
})
afterAll(() => vi.restoreAllMocks())

const login = () => post('/api/auth/login', '{"email":"a@x.com","password":"errada123"}')
const asked: Array<[string, () => Promise<Response>]> = [
  ['rota que não existe', () => send('/api/nada')],
  ['JSON malformado', () => post('/api/nota', '{"texto":')],
  ['sem login', () => send('/api/auth/me')],
  ['sair sem ter entrado', () => post('/api/auth/logout', '{}')],
  ['senha errada', login],
  ['link vencido', () => post('/api/auth/password/reset', '{"token":"nada","password":"senha-nova-1"}')],
  [
    'tentativas demais',
    async () => {
      for (let n = 0; n < 5; n++) await login()
      return login()
    },
  ],
]

it.each(asked)('%s: a mensagem está em português', async (_name, ask) => {
  const response = await ask()
  expect(response.status).toBeGreaterThanOrEqual(400)
  const { message } = (await response.json()) as { message?: string }
  expect(message).toEqual(expect.any(String))
  expect(message).not.toMatch(ENGLISH)
})

// O Elysia responde "Expected property 'email' to be string but found: undefined": aqui, o campo e o motivo.
const invalid: Array<[string, string, string, string]> = [
  ['campo que falta', '{}', '/texto', 'texto: campo obrigatório'],
  ['tipo errado', '{"texto":5}', '/texto', 'texto: precisa ser um texto'],
  ['curto demais', '{"texto":"oi","nome":""}', '/nome', 'nome: precisa ter pelo menos 1 caractere'],
  ['e-mail', '{"texto":"oi","email":"x"}', '/email', 'email: precisa ser um e-mail válido'],
  ['número fora da faixa', '{"texto":"oi","idade":200}', '/idade', 'idade: precisa ser 120 ou menos'],
  ['fora das opções', '{"texto":"oi","cor":"roxo"}', '/cor', 'cor: precisa ser um destes: azul, verde'],
  ['item de lista', '{"texto":"oi","itens":[{"id":"a"}]}', '/itens/0/id', 'itens.0.id: precisa ser um número'],
]

it.each(invalid)('entrada fora do schema (%s): 422 diz o campo e o motivo', async (_name, body, property, summary) => {
  const response = await post('/api/ficha', body)
  expect(response.status).toBe(422)
  const answer = (await response.json()) as { errors: Array<{ message: string; summary: string }> }
  expect(answer).toMatchObject({ success: false, error: summary, type: 'validation', property, summary })
  for (const problem of answer.errors) expect(`${problem.message} ${problem.summary}`).not.toMatch(ENGLISH)
})

it('os erros do framework dizem em português o que houve', () => {
  const context = {
    field: 'email',
    resource: 'Produto',
    resourceType: 'Produto',
    identifier: '7',
    service: 'correio',
    path: '/api/x',
  }
  for (const code of Object.values(ERROR_CODES)) {
    const error = createErrorFromCode(code, undefined, context)
    for (const text of [getErrorMessage(code), error.message, error.userMessage ?? '']) {
      expect(text, code).not.toMatch(ENGLISH)
    }
  }
  expect(fileTypeResponse({ property: 'body.foto', expected: 'image/png' }).error).not.toMatch(ENGLISH)
  for (const failure of [new MailUnavailableError('sem SMTP'), 'não é um Error']) {
    expect(classifyAuthError(failure).message).not.toMatch(ENGLISH)
  }
})
