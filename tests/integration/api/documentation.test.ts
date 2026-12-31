import { beforeAll, describe, expect, it, vi } from 'vitest'
import { Elysia, t } from 'elysia'
import { apiRoutes } from '@app/server/routes'
import { swaggerIntro, swaggerTags } from '@config/system/swagger.config'
import { pluginClientHooks } from '@core/server/plugin-client-hooks'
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

  it('a página põe o token CSRF e roda os códigos dos plugins antes do Scalar, sem `new Function`; a explicação vai no JSON', async () => {
    pluginClientHooks.register('onEdenInit', 'window.meu = "</script>" // fim')
    const page = await app.handle(new Request('http://localhost/swagger'))
    const html = await page.text()
    expect(page.headers.get('content-type')).toContain('text/html')
    const scripts = [...html.slice(0, html.indexOf('</head>')).matchAll(/<script>([\s\S]*?)<\/script>/g)].map(
      ([, code = '']) => code,
    )
    expect(scripts).toHaveLength(2)
    expect(html.indexOf('</head>')).toBeLessThan(html.indexOf('id="api-reference"'))
    expect(html).not.toContain('new Function')
    expect(html).not.toContain('Pedidos que gravam')

    // Rodam sozinhos, como o navegador os recebe.
    const fetch = vi.fn(async (_url: string, _init?: RequestInit) => new Response())
    const window: Record<string, unknown> = { fetch, location: { href: 'http://s/swagger', origin: 'http://s' } }
    for (const code of scripts) new Function('window', 'document', code)(window, { cookie: 'XSRF-TOKEN=abc' })
    await (window.fetch as typeof globalThis.fetch)('/api/users', { method: 'POST' })
    expect(new Headers(fetch.mock.lastCall?.[1]?.headers).get('x-csrf-token')).toBe('abc')
    expect(window.meu).toBe('</script>')
    expect(document.info.description).toContain('X-CSRF-Token')
  })
})
