import { beforeAll, describe, expect, it } from 'vitest'
import { Elysia, t } from 'elysia'
import { apiRoutes } from '@app/server/routes'
import { swaggerIntro, swaggerTags } from '@config/system/swagger.config'
import { documentation } from '@core/plugins/built-in/swagger'

interface Operation {
  summary?: string
  description?: string
  tags?: string[]
  parameters?: Array<{ name: string; in: string; description?: string }>
  requestBody?: unknown
  responses: Record<string, { description?: string; content?: Record<string, unknown> }>
}

const app = new Elysia()
  .use(apiRoutes)
  .use(documentation({ path: '/swagger', documentation: { info: { title: 'T', version: '1' } } }, swaggerIntro))
  .post('/depois', () => 'oi', { body: t.Object({ a: t.String() }), response: t.String() })

let document: { info: { description: string }; paths: Record<string, Record<string, Operation>> }
let operations: Array<[string, Operation]>

beforeAll(async () => {
  document = await (await app.handle(new Request('http://localhost/swagger/json'))).json()
  operations = Object.entries(document.paths)
    .filter(([path]) => path.startsWith('/api'))
    .flatMap(([path, methods]) =>
      Object.entries(methods).map(([method, op]): [string, Operation] => [`${method} ${path}`, op]),
    )
})

describe('documentação das rotas', () => {
  it('toda rota da API tem resumo, descrição e um grupo explicado', () => {
    const groups = swaggerTags.map(({ name }) => name)
    expect(operations.length).toBeGreaterThan(14)
    for (const [route, op] of operations) {
      expect(op.summary, route).toBeTruthy()
      expect(op.description, route).toBeTruthy()
      expect(op.tags, route).toHaveLength(1)
      expect(groups, route).toContain(op.tags![0])
    }
  })

  it('todo parâmetro e toda resposta têm descrição, e o formato é um só', () => {
    for (const [route, op] of operations) {
      for (const param of op.parameters ?? []) expect(param.description, `${route} ${param.name}`).toBeTruthy()
      for (const [status, response] of Object.entries(op.responses)) {
        expect(response.description, `${route} ${status}`).toBeTruthy()
        const type = `${route} ${status}` === 'get /api/metrics 200' ? 'text/plain' : 'application/json'
        expect(Object.keys(response.content ?? {}), `${route} ${status}`).toEqual([type])
      }
      if (op.requestBody) expect(op.responses, route).toHaveProperty('422')
    }
  })

  it('inclui rotas registradas depois do Swagger e texto puro como texto', () => {
    expect(document.paths['/depois']?.post?.responses['200']?.content).toHaveProperty('text/plain')
  })

  it('a página carrega os hooks dos plugins antes do Scalar e a explicação vai no JSON', async () => {
    const page = await app.handle(new Request('http://localhost/swagger'))
    const html = await page.text()
    expect(page.headers.get('content-type')).toContain('text/html')
    expect(html.indexOf('/api/__plugins/client-hooks')).toBeGreaterThan(0)
    expect(html.indexOf('/api/__plugins/client-hooks')).toBeLessThan(html.indexOf('id="api-reference"'))
    expect(html).not.toContain('X-CSRF-Token')
    expect(document.info.description).toContain('X-CSRF-Token')
  })
})
