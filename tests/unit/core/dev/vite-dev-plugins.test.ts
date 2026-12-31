// O que só existe no Vite do dev: imports conferidos.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { createServer, type ViteDevServer } from 'vite'
import { checkExportsPlugin } from '@core/dev/check-exports'
import { loadPages } from '@core/dev/load-pages'
import { livePlace, routePlace } from '@core/dev/find-place'

let server: ViteDevServer | undefined
let root = ''
afterEach(async () => {
  await server?.close()
  server = undefined
  rmSync(root, { recursive: true, force: true })
})

function write(files: Record<string, string>): string {
  root = mkdtempSync(join(tmpdir(), 'dev-'))
  for (const [file, code] of Object.entries(files)) {
    mkdirSync(dirname(join(root, file)), { recursive: true })
    writeFileSync(join(root, file), code)
  }
  return root
}

async function transform(files: Record<string, string>, url: string) {
  write(files)
  server = await createServer({
    root: join(root, 'app/client'),
    configFile: false,
    logLevel: 'silent',
    server: { middlewareMode: true, ws: false },
    plugins: [checkExportsPlugin(root)],
  })
  return server.transformRequest(url)
}

describe('nome importado que não existe', () => {
  const CARD = {
    'app/client/src/Card.tsx': `export interface Props { a: string }\nexport function Card() {\n  return null\n}\n`,
  }

  it('diz o arquivo, a linha e o que ele exporta', async () => {
    const page = { 'app/client/src/a.tsx': `\nimport { Cartao } from './Card'\nconsole.log(Cartao)\n` }
    const error = await transform({ ...CARD, ...page }, '/src/a.tsx').catch((e: Error) => e)
    expect(String(error)).toContain('app/client/src/Card.tsx não exporta `Cartao`')
    expect(String(error)).toContain('em app/client/src/a.tsx:2:10')
    expect(String(error)).toContain('`Props`, `Card`')
  })

  it('default importado de quem não tem', async () => {
    const page = { 'app/client/src/a.tsx': `import Card from './Card'\nconsole.log(Card)\n` }
    await expect(transform({ ...CARD, ...page }, '/src/a.tsx')).rejects.toThrow('não exporta um `default`')
  })

  it.each([
    ['certo', `import { Card } from './Card'\nconsole.log(Card)`],
    ['tipo', `import type { Sumiu } from './Card'\nexport const x: Sumiu = 1`],
    ['tudo com um nome', `import * as tudo from './Card'\nconsole.log(tudo)`],
    ['repassado por export *', `import { Card } from './todos'\nconsole.log(Card)`],
  ])('aceita: %s', async (_caso, code) => {
    const files = { ...CARD, 'app/client/src/todos.ts': `export * from './Card'\n`, 'app/client/src/a.tsx': code }
    expect(await transform(files, '/src/a.tsx')).not.toBeNull()
  })

  it('página sem export default', async () => {
    const files = { 'app/client/src/pages/sobre.tsx': 'export function Sobre() {\n  return null\n}\n' }
    await expect(transform(files, '/src/pages/sobre.tsx')).rejects.toThrow('não tem `export default`')
  })
})

it('uma página que não carrega guarda o erro para quando for aberta; as outras seguem', async () => {
  const pages = await loadPages({
    boa: async () => ({ default: 'boa' }),
    ruim: () => Promise.reject(new Error('não compila')),
  })
  expect(pages.boa).toEqual({ default: 'boa' })
  const broken = pages.ruim?.default as (() => void) | undefined
  expect(broken).toThrow('não compila')
})

describe('onde mexer', () => {
  it('no Live Component: a lista que recusou, ou a classe se ela não existe', () => {
    write({
      'app/server/live/LivePerfil.ts': `export class Outro {}\nexport class LivePerfil {\n  static publicActions = ['a']\n}\n`,
    })
    expect(livePlace(root, 'LivePerfil', 'ACTION_NOT_CALLABLE')).toMatchObject({ line: 3, column: 3 })
    expect(livePlace(root, 'LivePerfil', 'PROPERTY_REJECTED')).toMatchObject({ line: 2 })
    expect(livePlace(root, 'Sumiu', 'PROPERTY_REJECTED')).toBeUndefined()
  })

  it('na rota: pelo prefixo do arquivo, o método e o caminho', () => {
    write({
      'app/server/routes/users.routes.ts': `new Elysia({ prefix: '/users' })\n  .get('/', x)\n  .post('/', x)\n  .get('/:id', x)\n`,
    })
    const file = 'app/server/routes/users.routes.ts'
    expect(routePlace(root, 'GET', '/api/users/:id')).toMatchObject({ file, line: 4 })
    expect(routePlace(root, 'POST', '/api/users/')).toMatchObject({ file, line: 3 })
    expect(routePlace(root, 'GET', '/api/outra')).toBeUndefined()
  })
})
