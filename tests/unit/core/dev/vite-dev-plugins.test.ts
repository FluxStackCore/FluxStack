// O que só existe no Vite do dev: imports conferidos e ícones soltos.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { createServer, type ViteDevServer } from 'vite'
import { checkExportsPlugin } from '@core/dev/check-exports'
import { lightIconsPlugin } from '@core/dev/light-icons'
import { typeReporter } from '@core/dev/watch-types'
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
    plugins: [checkExportsPlugin(root), lightIconsPlugin(root)],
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

  it('nome que nem o arquivo nem quem ele repassa com export * tem', async () => {
    const files = {
      ...CARD,
      'app/client/src/todos.ts': `export * from './mais'\nexport const Outro = 1\n`,
      'app/client/src/mais.ts': `export * from './Card'\nexport * from './todos'\n`,
    }
    const wrong = { ...files, 'app/client/src/a.tsx': `import { Cartao } from './todos'\nconsole.log(Cartao)\n` }
    const error = await transform(wrong, '/src/a.tsx').catch((e: Error) => e)
    expect(String(error)).toContain('app/client/src/todos.ts não exporta `Cartao`')
    expect(String(error)).toContain('`Outro`, `Props`, `Card`')
  })

  it('export * não repassa o default', async () => {
    const files = {
      'app/client/src/b.ts': 'export default 1\n',
      'app/client/src/todos.ts': `export * from './b'\n`,
      'app/client/src/a.tsx': `import b from './todos'\nconsole.log(b)\n`,
    }
    await expect(transform(files, '/src/a.tsx')).rejects.toThrow('não exporta um `default`')
  })

  it('export * de um pacote: não dá para saber os nomes, e não reclama', async () => {
    const files = {
      'node_modules/lib/package.json': '{"name":"lib","type":"module","exports":"./index.js"}',
      'node_modules/lib/index.js': 'export const Lib = 1\n',
      'app/client/src/todos.ts': `export * from 'lib'\n`,
      'app/client/src/a.tsx': `import { Lib } from './todos'\nconsole.log(Lib)\n`,
    }
    expect(await transform(files, '/src/a.tsx')).not.toBeNull()
  })

  it('página com export default e export * é aceita', async () => {
    const page = `export * from '../Card'\nexport default function Sobre() {\n  return null\n}\n`
    expect(await transform({ ...CARD, 'app/client/src/pages/sobre.tsx': page }, '/src/pages/sobre.tsx')).not.toBeNull()
  })

  it('página sem export default', async () => {
    const files = { 'app/client/src/pages/sobre.tsx': 'export function Sobre() {\n  return null\n}\n' }
    await expect(transform(files, '/src/pages/sobre.tsx')).rejects.toThrow('não tem `export default`')
  })
})

it('react-icons: só os ícones pedidos são carregados', async () => {
  const icon = (name: string) => `export function ${name} (props) {\n  return GenIcon({"tag":"${name}"})(props);\n};\n`
  const files = {
    'package.json': '{}',
    'node_modules/react-icons/package.json': '{"name":"react-icons","exports":{"./*":"./*/index.mjs"}}',
    'node_modules/react-icons/lib/index.mjs': 'export const GenIcon = (data) => () => data\n',
    'node_modules/react-icons/fa/index.mjs': `import { GenIcon } from '../lib/index.mjs';\n${icon('FaA')}${icon('FaB')}${icon('FaAb')}`,
    'app/client/src/a.tsx': `import { FaA, FaAb as Outro } from 'react-icons/fa'\nconsole.log(FaA, Outro)\n`,
  }
  await transform(files, '/src/a.tsx')
  const loaded = await server?.transformRequest('\0fluxstack-icons/fa/FaA+FaAb')
  expect(loaded?.code).toContain('"FaA"')
  expect(loaded?.code).toContain('"FaAb"')
  expect(loaded?.code).not.toContain('"FaB"')
})

it('tipos: um resumo por rodada, e silêncio enquanto está certo', () => {
  const lines: string[] = []
  const report = typeReporter((text) => lines.push(text))
  report('12:00:00 - Starting compilation in watch mode...\n\n12:00:01 - Found 0 errors. Watching for file changes.\n')
  expect(lines).toEqual([])
  report("app\\server\\x.ts(3,5): error TS2339: Property 'a' does not ex")
  report('ist.\ncore/server/live/auto-generated-components.ts(1,1): error TS2307: x\nFound 2 errors. Watching for\n')
  expect(lines).toHaveLength(1)
  expect(lines[0]).toContain("Property 'a' does not exist.")
  expect(lines[0]).toContain('app/server/x.ts:3:5')
  expect(lines[0]).not.toContain('auto-generated')
  report('Found 0 errors. Watching for file changes.\n')
  expect(lines[1]).toContain('Tipos certos')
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
