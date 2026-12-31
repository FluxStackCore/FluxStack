import { beforeAll, describe, expect, it, vi } from 'vitest'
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
  .use(
    documentation(
      {
        path: '/swagger',
        documentation: { info: { title: 'T', version: '1' } },
        swaggerOptions: { tryItOutEnabled: true },
      },
      swaggerIntro,
    ),
  )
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

  it('a tela vem toda do próprio servidor, sem código no HTML', async () => {
    const page = await app.handle(new Request('http://localhost/swagger'))
    const html = await page.text()
    expect(page.headers.get('content-type')).toContain('text/html')
    const files = [...html.matchAll(/(?:src|href)="([^"]+)"/g)].map(([, file]) => file)
    expect(files).toEqual(['/swagger/swagger-ui.css', '/swagger/start.js', '/swagger/swagger-ui-bundle.js'])
    expect(html).not.toMatch(/https?:|<script>/)
    expect(html).not.toContain('Pedidos que gravam')
    expect(document.info.description).toContain('X-CSRF-Token')
  })

  it('a rota que entregava código de plugin como texto saiu (#173)', async () => {
    expect((await app.handle(new Request('http://localhost/api/__plugins/client-hooks'))).status).toBe(404)
    expect(Object.keys(document.paths).filter((path) => path.includes('__plugins'))).toEqual([])
    expect(swaggerTags.map(({ name }) => name)).not.toContain('Plugins')
  })

  it('antes de a tela abrir: token CSRF e as opções da configuração, sem `new Function`', async () => {
    const code = await (await app.handle(new Request('http://localhost/swagger/start.js'))).text()
    expect(code).not.toContain('new Function')

    const fetch = vi.fn(async (_url: string, _init?: RequestInit) => new Response())
    const window: Record<string, unknown> = { fetch, location: { href: 'http://s/swagger', origin: 'http://s' } }
    const open = vi.fn()
    const onLoad: Array<() => void> = []
    new Function('window', 'document', 'matchMedia', 'addEventListener', 'SwaggerUIBundle', code)(
      window,
      { cookie: 'XSRF-TOKEN=abc' },
      () => ({ matches: false }),
      (_name: string, run: () => void) => onLoad.push(run),
      open,
    )
    await (window.fetch as typeof globalThis.fetch)('/api/users', { method: 'POST' })
    expect(new Headers(fetch.mock.lastCall?.[1]?.headers).get('x-csrf-token')).toBe('abc')

    expect(open).not.toHaveBeenCalled()
    onLoad.forEach((run) => run())
    // Sem `validatorUrl: null`, a tela mandaria o endereço do site a um serviço de fora.
    expect(open).toHaveBeenCalledWith(
      expect.objectContaining({ url: '/swagger/json', validatorUrl: null, tryItOutEnabled: true }),
    )
  })
})
