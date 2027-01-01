// O que o framework responde sem ninguém configurar nada.
import { Elysia, t } from 'elysia'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { FluxStackFramework } from '@core/framework/server'
import { swaggerPlugin } from '@core/plugins/built-in/swagger'
import { pluginsConfig } from '@config'

async function boot(plugin?: Parameters<FluxStackFramework['use']>[0]) {
  const framework = new FluxStackFramework()
  if (plugin) framework.use(plugin)
  framework.routes(
    new Elysia({ prefix: '/api' })
      .get('/oi', ({ set }) => {
        set.headers['x-rota'] = 'sim'
        return { ok: true }
      })
      .post('/entrar', () => 'ok', {
        body: t.Object({ email: t.String({ format: 'email' }), password: t.String({ minLength: 6 }) }),
      })
      .post('/codigo', () => 'ok', { body: t.Object({ n: t.Number({ error: () => ({ codigo: 'X1' }) }) }) })
      .post('/nome', () => 'ok', { body: t.Object({ nome: t.String({ minLength: 2, error: 'Informe o nome.' }) }) }),
  )
  await framework.start()
  const app = framework.getApp()
  return (path: string, init?: RequestInit) => app.handle(new Request(`http://localhost${path}`, init))
}
const json = (body: unknown): RequestInit => ({
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify(body),
})

describe('422', () => {
  it('diz o campo e o motivo, sem devolver o que a pessoa digitou', async () => {
    const send = await boot()
    const response = await send('/api/entrar', json({ email: 'errado', password: 'minha-senha' }))
    const text = await response.text()
    expect(response.status).toBe(422)
    expect(text).not.toContain('minha-senha')
    expect(text).not.toContain('errado')
    expect(JSON.parse(text)).toMatchObject({ success: false, type: 'validation', on: 'body', property: '/email' })
    expect(JSON.parse(text).error).toBeTruthy()
    expect(JSON.parse(text).summary).toBeTruthy()
  })

  it('a mensagem escrita no schema aparece', async () => {
    const send = await boot()
    const body = await (await send('/api/nome', json({ nome: '' }))).json()
    expect(body).toMatchObject({ success: false, error: 'Informe o nome.', property: '/nome' })
  })
})

it('o erro em objeto escrito no schema chega inteiro', async () => {
  const send = await boot()
  const response = await send('/api/codigo', json({ n: 'a' }))
  expect(response.status).toBe(422)
  expect(await response.json()).toMatchObject({ codigo: 'X1', success: false, property: '/n' })
})

describe('HEAD', () => {
  it('responde o mesmo que o GET, sem corpo', async () => {
    const send = await boot()
    const found = await send('/api/oi', { method: 'HEAD' })
    expect(found.status).toBe(200)
    expect(found.headers.get('x-rota')).toBe('sim')
    expect(await found.text()).toBe('')
    expect((await send('/api/nao-existe', { method: 'HEAD' })).status).toBe(404)
  })
})

it('validação de plugin que quebra recusa o pedido, em vez de deixar passar', async () => {
  const send = await boot({
    name: 'conferente',
    onRequestValidation: () => {
      throw new Error('quebrou')
    },
  })
  expect((await send('/api/oi')).status).toBe(500)
})

describe('Swagger', () => {
  const original = { ...pluginsConfig }
  afterEach(() => {
    Object.assign(pluginsConfig, original)
    vi.unstubAllEnvs()
    vi.resetModules()
  })

  it('com login ligado e sem senha, não inicia', async () => {
    Object.assign(pluginsConfig, { swaggerEnabled: true, swaggerAuthEnabled: true, swaggerAuthPassword: '' })
    await expect(boot(swaggerPlugin)).rejects.toThrow('SWAGGER_AUTH_PASSWORD')
  })

  it('a senha pode ter dois-pontos', async () => {
    Object.assign(pluginsConfig, { swaggerEnabled: true, swaggerAuthEnabled: true, swaggerAuthPassword: 'ab:cd' })
    const send = await boot(swaggerPlugin)
    const open = async (login: string) =>
      (await send('/swagger', { headers: { authorization: `Basic ${btoa(login)}` } })).status
    expect(await open('admin:ab:cd')).toBe(200)
    expect(await open('admin:ab')).toBe(401)
    expect(await open('admin:ab:cd:e')).toBe(401)
  })

  it('a senha vale também para os arquivos da tela', async () => {
    Object.assign(pluginsConfig, { swaggerEnabled: true, swaggerAuthEnabled: true, swaggerAuthPassword: 'ab' })
    const send = await boot(swaggerPlugin)
    for (const file of ['json', 'start.js', 'swagger-ui-bundle.js', 'swagger-ui.css']) {
      expect((await send(`/swagger/${file}`)).status, file).toBe(401)
    }
  })

  it('os textos do projeto chegam por opção; sem eles, sai só o que as rotas declaram (#116)', async () => {
    Object.assign(pluginsConfig, { swaggerEnabled: true, swaggerAuthEnabled: false })
    const document = async (plugin: Parameters<FluxStackFramework['use']>[0]) =>
      (await (await boot(plugin))('/swagger/json')).json()

    const described = await document(
      swaggerPlugin.with({
        intro: 'Leia antes de usar.',
        tags: [{ name: 'Loja', description: 'Produtos e pedidos' }],
        securitySchemes: { chave: { type: 'apiKey', in: 'header', name: 'x-chave' } },
      }),
    )
    expect(described.tags).toEqual([{ name: 'Loja', description: 'Produtos e pedidos' }])
    expect(described.info.description).toContain('Leia antes de usar.')
    expect(described.components.securitySchemes).toEqual({ chave: { type: 'apiKey', in: 'header', name: 'x-chave' } })

    const plain = await document(swaggerPlugin)
    expect(plain.paths).toHaveProperty('/api/oi')
    expect(plain.tags ?? []).toEqual([])
    expect(plain.info.description).toBe('API do app')
    expect(plain.components?.securitySchemes).toBeUndefined()
  })

  it('em produção só aparece se for pedido', async () => {
    const enabled = async (env: Record<string, string>) => {
      vi.resetModules()
      for (const [name, value] of Object.entries(env)) vi.stubEnv(name, value)
      return (await import('@config/system/plugins.config')).pluginsConfig.swaggerEnabled
    }
    vi.stubEnv('SWAGGER_ENABLED', undefined)
    expect(await enabled({ NODE_ENV: 'production' })).toBe(false)
    expect(await enabled({ NODE_ENV: 'development' })).toBe(true)
    expect(await enabled({ NODE_ENV: 'production', SWAGGER_ENABLED: 'true' })).toBe(true)
  })
})
