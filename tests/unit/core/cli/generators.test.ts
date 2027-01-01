import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { generatorRegistry } from '@core/cli/generators'
import type { GeneratorContext } from '@core/cli/generators/types'
import { buildRouteTable } from '@core/client/framework/route-table'

// Dentro de node_modules: os arquivos gerados acham `elysia`, e o git e o Biome não os veem.
const cache = join(process.cwd(), 'node_modules', '.cache')
let project: string

const silent = { info() {}, warn() {}, error() {}, debug() {} }
const generate = (type: string, name: string, template?: string, force = false) =>
  generatorRegistry
    .get(type)!
    .generate({ workingDir: project, config: {}, logger: silent, utils: {} } as unknown as GeneratorContext, {
      name,
      template,
      force,
    })

const routesIndex = 'app/server/routes/index.ts'

beforeAll(async () => {
  mkdirSync(cache, { recursive: true })
  project = mkdtempSync(join(cache, 'fluxstack-gen-'))
  mkdirSync(join(project, 'app/server/routes'), { recursive: true })
  writeFileSync(join(project, routesIndex), '// rotas do projeto\n')
  await generate('route', 'blog-post', undefined, true)
  await generate('route', 'tag', 'minimal')
  await generate('component', 'AboutUs', 'page')
  for (const template of ['basic', 'functional', 'form', 'full'])
    await generate('component', `Tela-${template}`, template)
  await generate('component', 'ContactForm', 'form')
  await generate('controller', 'pedido')
  await generate('service', 'cliente')
  await generate('controller', 'nota', 'minimal')
  for (const template of ['minimal', 'repository']) await generate('service', `svc-${template}`, template)
})
afterAll(() => rmSync(project, { recursive: true, force: true }))

describe('flux generate', () => {
  it('route responde em /api/<nome>s, também com erro', () => {
    const script = `
      const { Elysia } = await import('elysia')
      const { blogPostRoutes } = await import('./app/server/routes/blog-post.routes.ts')
      const { tagRoutes } = await import('./app/server/routes/tag.routes.ts')
      const app = new Elysia({ prefix: '/api' }).use(blogPostRoutes).use(tagRoutes)
      const call = async (method, path, body) => {
        const headers = { 'content-type': 'application/json' }
        const init = { method, headers, ...(body && { body: JSON.stringify(body) }) }
        const res = await app.handle(new Request('http://localhost/api' + path, init))
        return [res.status, await res.json().catch(() => null)]
      }
      const created = await call('POST', '/blog-posts', { name: 'a' })
      const id = created[1].item.id
      console.log(JSON.stringify({
        created: created[0],
        list: await call('GET', '/blog-posts'),
        updated: await call('PUT', '/blog-posts/' + id, { description: 'b' }),
        invalid: (await call('POST', '/blog-posts', {}))[0],
        deleted: (await call('DELETE', '/blog-posts/' + id))[0],
        missing: await call('GET', '/blog-posts/' + id),
        tags: await call('GET', '/tags'),
      }))`
    const run = spawnSync('bun', ['-e', script], { cwd: project, encoding: 'utf-8', timeout: 60_000 })
    expect(run.status, run.stderr).toBe(0)
    const result = JSON.parse(run.stdout)
    expect(result).toMatchObject({
      created: 201,
      list: [200, { success: true, items: [{ name: 'a' }] }],
      updated: [200, { item: { name: 'a', description: 'b' } }],
      invalid: 422,
      deleted: 200,
      missing: [404, { success: false, error: 'BlogPost não existe' }],
      tags: [200, { success: true, items: [] }],
    })
  }, 60_000)

  it('route não mexe em routes/index.ts, nem com --force', () => {
    expect(readFileSync(join(project, routesIndex), 'utf-8')).toBe('// rotas do projeto\n')
  })

  it('component --template page cria um arquivo que vira rota', () => {
    const files = readdirSync(join(project, 'app/client/src/pages'), { recursive: true, encoding: 'utf-8' })
    const page = { default: () => null }
    const table = buildRouteTable(
      Object.fromEntries(files.map((file) => [`../pages/${file.replaceAll('\\', '/')}`, page])),
    )
    expect(table.routes.map((route) => route.path)).toEqual(['/about-us'])
  })

  it('controller CRUD cria também o que importa, e grava', () => {
    const script = `
      const { PedidoController } = await import('./app/server/controllers/pedido.controller.ts')
      const app = new PedidoController().routes()
      const send = (method, path, body) => app.handle(new Request('http://localhost/pedidos' + path, {
        method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })).then((r) => r.json())
      const { data } = await send('POST', '', { name: 'a' })
      console.log(JSON.stringify((await send('PUT', '/' + data.id, { name: 'b' })).data.name))`
    const run = spawnSync('bun', ['-e', script], { cwd: project, encoding: 'utf-8', timeout: 60_000 })
    expect(run.stdout.trim().split('\n').at(-1), run.stderr).toBe('"b"')
  }, 60_000)

  it('form não repete o sufixo, e tela com estado é client component', () => {
    const file = join(project, 'app/client/src/components/ContactForm/ContactForm.tsx')
    expect(readFileSync(file, 'utf-8')).toMatch(/^'use client'/)
  })

  it('arquivos que já existem são erro, e não "criado"', async () => {
    await expect(generate('component', 'AboutUs', 'page')).rejects.toThrow('--force')
  })

  it('o código gerado passa no tsc do projeto', () => {
    writeFileSync(
      join(project, 'tsconfig.json'),
      JSON.stringify({
        extends: '../../../tsconfig.json',
        include: ['app/**/*', '../../../app/client/src/vite-env.d.ts'],
        exclude: [],
      }),
    )
    const run = spawnSync('bunx', ['tsc', '--noEmit', '-p', project], { encoding: 'utf-8', shell: true })
    expect(run.stdout).toBe('')
    expect(run.status).toBe(0)
  }, 120_000)
})
