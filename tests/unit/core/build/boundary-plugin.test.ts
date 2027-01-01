// @vitest-environment node
// Código do servidor no JavaScript do navegador passava calado pelo tsc e pelo build.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { build, createServer, type InlineConfig, type Plugin } from 'vite'
import { liveStripPlugin } from '@fluxstack/live/build'
import { boundaryPlugin, findClientOnly } from '@core/build/boundary-plugin'
import { fluxstackVitePlugins } from '@core/build/vite-plugins'

const projects: string[] = []
// Com VITEST definida, o liveStripPlugin não troca os componentes por stubs.
beforeEach(() => void vi.stubEnv('VITEST', ''))
afterEach(() => {
  vi.unstubAllEnvs()
  for (const dir of projects.splice(0)) rmSync(dir, { recursive: true, force: true })
})

const SERVER_FILES = {
  'app/server/artigos.ts': `export interface Artigo { slug: string }\nexport const listar = () => 'SELECT-SECRETO'\n`,
  'app/server/acao.ts': `'use server'\nexport const salvar = async () => 'x'\n`,
  'app/server/live/LiveX.ts': `import { listar } from '../artigos'\nimport { LiveComponent } from '@fluxstack/live'\nexport class LiveX extends LiveComponent {\n  static componentName = 'LiveX'\n  static defaultState = { n: 0 }\n  ler() { return listar() }\n}\n`,
  'config/banco.ts': `export const url = 'SENHA'\n`,
  '.env': 'DATABASE_URL=SENHA\n',
  'core/config/system/session.config.ts': `export const sessionConfig = { secret: process.env.SEGREDO }\n`,
  'core/utils/cookie.ts': `import { sessionConfig } from '../config/system/session.config'\nexport const cookie = () => sessionConfig.secret\n`,
  // O framework como pacote (#116).
  'node_modules/fluxstack/config/system/session.config.ts': `export const sessionConfig = { secret: process.env.SEGREDO }\n`,
  'node_modules/fluxstack/utils/cookie.ts': `import { sessionConfig } from '../config/system/session.config'\nexport const cookie = () => sessionConfig.secret\n`,
  'node_modules/fluxstack/utils/disco.ts': `import { readFileSync } from 'fs'\nexport const ler = () => readFileSync('x')\n`,
}

function project(files: Record<string, string>, extra: Plugin[] = []): InlineConfig {
  const dir = mkdtempSync(join(tmpdir(), 'fronteira-'))
  projects.push(dir)
  for (const [file, code] of Object.entries({ ...SERVER_FILES, ...files })) {
    mkdirSync(dirname(join(dir, file)), { recursive: true })
    writeFileSync(join(dir, file), code)
  }
  return {
    root: join(dir, 'app/client'),
    configFile: false,
    logLevel: 'silent',
    plugins: [boundaryPlugin(dir), liveStripPlugin(), ...extra],
    resolve: {
      alias: [{ find: /^@server\/(?!live\/)/, replacement: `${join(dir, 'app/server').replace(/\\/g, '/')}/` }],
    },
    build: { write: false, rollupOptions: { input: join(dir, 'app/client/src/main.ts') } },
  }
}

async function bundle(files: Record<string, string>, extra?: Plugin[]): Promise<string> {
  const result = await build(project(files, extra))
  const outputs = Array.isArray(result) ? result : 'output' in result ? [result] : []
  const written = outputs.flatMap(({ output }) =>
    output.map((file) => (file.type === 'chunk' ? file.code : file.source)),
  )
  return written.map(String).join('\n')
}

describe('o que chega ao navegador', () => {
  it.each([
    ['caminho relativo', `import { listar } from '../../server/artigos'\nconsole.log(listar())`],
    ['alias', `import { listar } from '@server/artigos'\nconsole.log(listar())`],
    ['import dinâmico', `import('@server/artigos').then(console.log)`],
    ['reexportação', `export * from '@server/artigos'`],
    ['configuração', `import { url } from '../../../config/banco'\nconsole.log(url)`],
    [
      'configuração do framework',
      `import { sessionConfig } from '../../../core/config/system/session.config'\nconsole.log(sessionConfig)`,
    ],
    ['arquivo do framework que lê a configuração', `import { cookie } from '../../../core/utils/cookie'\ncookie()`],
    [
      'configuração do framework em node_modules',
      `import { sessionConfig } from 'fluxstack/config/system/session.config'\nconsole.log(sessionConfig)`,
    ],
    [
      'arquivo do framework em node_modules que lê a configuração',
      `import { cookie } from 'fluxstack/utils/cookie'\ncookie()`,
    ],
    ['arquivo do framework em node_modules que usa o Node', `import { ler } from 'fluxstack/utils/disco'\nler()`],
    ['ação sem o RSC (modo SPA)', `import { salvar } from '@server/acao'\nsalvar()`],
    ['new URL', `console.log(new URL('../../server/artigos.ts', import.meta.url).href)`],
    ['new URL sem a extensão', `console.log(new URL('../../server/artigos', import.meta.url).href)`],
    ['new URL a partir da raiz do site', `console.log(new URL('/../server/artigos.ts', import.meta.url).href)`],
    ['new URL com comentário', 'console.log(new URL(/* o quê */ `../../server/artigos.ts`, import.meta.url).href)'],
    [
      'new URL com o nome montado na hora',
      `console.log((n: string) => new URL(\`../../server/\${n}.ts\`, import.meta.url).href)`,
    ],
    ['new URL com `as`', `console.log(new URL('../../server/artigos.ts', import.meta.url as string).href)`],
    ['new URL com `!`', `console.log(new URL('../../server/artigos.ts', import.meta.url!).href)`],
    [
      'new URL com o arquivo entre parênteses',
      `console.log(new URL(('../../server/artigos.ts'), import.meta.url).href)`,
    ],
    [
      'new URL com `satisfies`',
      `console.log(new URL('../../server/artigos.ts' satisfies string, import.meta.url).href)`,
    ],
    ['new URL do .env', `console.log(new URL('../../../.env', import.meta.url).href)`],
    ['web worker que é um arquivo do servidor', `new Worker(new URL('../../server/artigos.ts', import.meta.url))`],
    ['módulo do Bun', `import { Database } from 'bun:sqlite'\nconsole.log(Database)`],
    ['módulo do Node', `import { readFileSync } from 'fs'\nconsole.log(readFileSync)`],
  ])('recusa %s', async (_caso, code) => {
    await expect(bundle({ 'app/client/src/main.ts': code })).rejects.toThrow('Código do servidor no navegador')
  })

  it
    .runIf(process.platform === 'win32')
    .each([
      `import { listar } from '../../SERVER/artigos'\nconsole.log(listar())`,
      `console.log(new URL('../../SERVER/artigos.ts', import.meta.url).href)`,
    ])('recusa o caminho com maiúsculas trocadas, que o Windows abre: %s', async (code) => {
    await expect(bundle({ 'app/client/src/main.ts': code })).rejects.toThrow('importa app/server/artigos.ts')
  })

  it.each([
    `import texto from '@server/acao?raw'\nconsole.log(texto)`,
    `console.log(new URL('../../server/acao.ts', import.meta.url).href)`,
  ])("recusa o texto de um arquivo 'use server', que não é a chamada da ação: %s", async (code) => {
    const files = { 'app/client/src/main.ts': code }
    await expect(bundle(files, [{ name: 'rsc:use-client' }])).rejects.toThrow('importa app/server/acao.ts')
  })

  it('new URL: diz a linha, e aceita arquivo de tela e menção num comentário', async () => {
    const files = { 'app/client/src/main.ts': `\nnew URL('../../server/artigos.ts', import.meta.url)` }
    await expect(bundle(files)).rejects.toThrow('em app/client/src/main.ts:2:1')
    const code = await bundle({
      'app/client/src/main.ts': `// new URL('../../server/artigos.ts', import.meta.url)\nconsole.log(new URL('./nota.txt', import.meta.url).href)`,
      'app/client/src/nota.txt': 'nota',
    })
    expect(code).toContain('data:text/plain')
  })

  it('new URL: caminho vazio ou com nome de módulo do Node é endereço, e o build passa', async () => {
    const main = `console.log(new URL('', import.meta.url).href, new URL('events', import.meta.url).href)`
    await expect(bundle({ 'app/client/src/main.ts': main })).resolves.toContain('events')
  })

  /** O site como o SPA o monta, a partir do index.html. */
  const bundleHtml = (html: string, files: Record<string, string> = {}) => {
    const config = project({ 'app/client/index.html': html, 'app/client/src/main.ts': 'console.log(1)', ...files })
    return build({ ...config, build: { write: false } })
  }

  it.each([
    ['script', `<script type="module">console.log(new URL('../server/artigos.ts', import.meta.url).href)</script>`],
    ['imagem', `<img src="../server/artigos.ts"><script type="module" src="/src/main.ts"></script>`],
    ['estilo', `<style>a { background: url(../server/artigos.ts) }</style>`],
  ])('recusa o arquivo do servidor que o index.html aponta: %s', async (_caso, html) => {
    await expect(bundleHtml(html)).rejects.toThrow(/Código do servidor no navegador: .*app\/server\/artigos\.ts/)
  })

  it.each([
    ['direto', { 'a.css': `a { background: url('../../server/artigos.ts') }` }],
    ['pedindo para embutir', { 'a.css': `a { background: url(../../server/artigos.ts?inline) }` }],
    ['com apelido', { 'a.css': `a { background: url("@server/artigos.ts") }` }],
    ['da configuração', { 'a.css': `a { background: url(../../../config/banco.ts) }` }],
    [
      'num CSS importado por outro',
      { 'a.css': `@import './b.css';`, 'b.css': `a { background: url(../../server/artigos.ts) }` },
    ],
  ])('recusa o url() de um CSS que leva a um arquivo do servidor: %s', async (_caso, styles) => {
    const files = Object.fromEntries(Object.entries(styles).map(([name, css]) => [`app/client/src/${name}`, css]))
    await expect(bundle({ ...files, 'app/client/src/main.ts': `import './a.css'` })).rejects.toThrow(
      /Código do servidor no navegador: .*(?:artigos|banco)\.ts/,
    )
  })

  it('CSS: diz a linha; comentário, imagem do servidor e arquivo de tela passam', async () => {
    const main = { 'app/client/src/main.ts': `import './a.css'` }
    const wrong = { ...main, 'app/client/src/a.css': `a {\n  background: url('../../server/artigos.ts');\n}` }
    await expect(bundle(wrong)).rejects.toThrow('em app/client/src/a.css:2:1')
    const code = await bundle({
      ...main,
      'app/server/logo.png': 'imagem',
      'app/client/src/nota.txt': 'nota',
      'app/client/src/a.css': `/* url(../../server/artigos.ts) */\na { background: url(../../server/logo.png); mask: url(nota.txt) }`,
    })
    expect(code).toContain('data:image/png')
    expect(code).toContain('data:text/plain')
  })

  it('o limite que o projeto escolhe para embutir arquivos continua valendo', async () => {
    const files = {
      'app/client/src/main.ts': `console.log(new URL('./nota.txt', import.meta.url).href)`,
      'app/client/src/nota.txt': 'x'.repeat(5000),
    }
    const withLimit = async (assetsInlineLimit?: number | (() => boolean)) => {
      const config = project(files)
      const result = await build({
        ...config,
        build: { ...config.build, ...(assetsInlineLimit === undefined ? {} : { assetsInlineLimit }) },
      })
      return JSON.stringify(result).includes('data:text/plain')
    }
    expect(await withLimit()).toBe(false)
    expect(await withLimit(0)).toBe(false)
    expect(await withLimit(6000)).toBe(true)
    expect(await withLimit(() => true)).toBe(true)
  })

  it('recusa módulo do Node também no build de produção, em que o Vite usa outro nome para o módulo vazio', async () => {
    vi.stubEnv('NODE_ENV', 'production')
    const code = `import { readFileSync } from 'node:fs'\nconsole.log(readFileSync)`
    await expect(bundle({ 'app/client/src/main.ts': code })).rejects.toThrow('Código do servidor no navegador')
  })

  it('diz quem importou, o caminho até lá e o que fazer', async () => {
    const files = {
      'app/client/src/main.ts': `import './Busca'\n`,
      'app/client/src/Busca.ts': `import { listar } from '@server/artigos'\nconsole.log(listar())\n`,
    }
    const error: Error = await bundle(files).then(
      () => new Error('passou'),
      (e: Error) => e,
    )
    expect(error.message).toContain('app/client/src/Busca.ts importa app/server/artigos.ts')
    expect(error.message).toMatch(/src\/main\.ts\s+→ app\/client\/src\/Busca\.ts\s+→ app\/server\/artigos\.ts/)
    expect(error.message).toContain('import type')
  })

  it('aceita tipos, Live Components por alias ou caminho relativo, e ações com o RSC', async () => {
    const code = await bundle(
      {
        'app/client/src/main.ts': [
          `import type { Artigo } from '@server/artigos'`,
          `import { LiveX } from '@server/live/LiveX'`,
          `import { LiveX as Mesmo } from '../../server/live/LiveX'`,
          `import { salvar } from '@server/acao'`,
          `const a: Artigo = { slug: 'ok-no-navegador' }`,
          `console.log(a, LiveX, Mesmo, salvar)`,
        ].join('\n'),
      },
      [{ name: 'rsc:use-client' }],
    )
    expect(code).toContain('ok-no-navegador')
    expect(code).not.toContain('SELECT-SECRETO')
  })
})

describe('web worker, que o Vite monta com uma lista própria de plugins', () => {
  const page = { 'app/client/src/main.ts': `new Worker(new URL('./w.ts', import.meta.url), { type: 'module' })` }
  /** O plugin que o projeto recebe: sem nada no vite.config.ts dele. */
  async function buildWorker(worker: string): Promise<string> {
    const plugin = (dir: string) =>
      fluxstackVitePlugins(dir).find(
        (item): item is Plugin => !!item && 'name' in item && item.name === 'fluxstack:worker',
      )
    const config = project({ ...page, 'app/client/src/w.ts': worker })
    const found = plugin(projects.at(-1) ?? '')
    const result = await build({ ...config, plugins: [...(config.plugins ?? []), ...(found ? [found] : [])] })
    return JSON.stringify(result)
  }

  it.each([
    ['código do servidor', `import { listar } from '@server/artigos'\npostMessage(listar())`],
    ['configuração', `import { url } from '../../../config/banco'\npostMessage(url)`],
    ['uma ação, que no worker iria inteira', `import { salvar } from '@server/acao'\npostMessage(String(salvar))`],
    ['new URL', `postMessage(new URL('../../server/artigos.ts', import.meta.url).href)`],
  ])('recusa %s', async (_caso, code) => {
    await expect(buildWorker(code)).rejects.toThrow('app/client/src/w.ts importa')
  })

  it('aceita código de tela, e Live Component vai como stub', async () => {
    const output = await buildWorker(
      `import { LiveX } from '@server/live/LiveX'\npostMessage(['worker-da-tela', LiveX.componentName])`,
    )
    expect(output).toContain('worker-da-tela')
    expect(output).not.toContain('SELECT-SECRETO')
  })

  it('no dev, o arquivo do servidor que o worker importa é recusado ao ser pedido', async () => {
    const server = await createServer({
      ...project({
        ...page,
        'app/client/src/w.ts': `import { listar } from '../../server/artigos'\npostMessage(listar())`,
      }),
      server: { middlewareMode: true, ws: false },
      optimizeDeps: { noDiscovery: true },
    })
    try {
      const { client } = server.environments
      const code = (await client.transformRequest('/src/w.ts?worker_file&type=module'))?.code ?? ''
      const [, url = ''] = /from "(.+?)"/.exec(code) ?? []
      await expect(client.transformRequest(url)).rejects.toThrow('importa app/server/artigos.ts')
    } finally {
      await server.close()
    }
  })
})

describe("falta de 'use client'", () => {
  it('em dev e no build: arquivo, linha e o que fazer', async () => {
    const server = await createServer({
      ...project({
        'app/client/src/Busca.tsx': `// não tem 'use client'\nimport { useState } from 'react'\nexport const Busca = () => useState(0)\n`,
        'app/client/src/Certo.tsx': `/* nota */\n'use client'\nimport { useState } from 'react'\nexport const Certo = () => useState(0)\n`,
      }),
      environments: { rsc: {} },
      server: { middlewareMode: true, ws: false },
      optimizeDeps: { noDiscovery: true },
    })
    try {
      const rsc = server.environments.rsc
      await expect(rsc?.transformRequest('/src/Busca.tsx')).rejects.toThrow(
        /app\/client\/src\/Busca\.tsx:2 usa useState[\s\S]*comece app\/client\/src\/Busca\.tsx com a linha 'use client'/,
      )
      await expect(rsc?.transformRequest('/src/Certo.tsx')).resolves.toBeTruthy()
    } finally {
      await server.close()
    }
  })

  it.each([
    [`import React from 'react'\n\nReact.useEffect(() => {})`, { name: 'React.useEffect', line: 3 }],
    [`import { Live } from '@/core/client'`, { name: 'Live', line: 1 }],
    [`import {\n  type ReactNode,\n  useRef,\n} from 'react'`, { name: 'useRef', line: 3 }],
    [`import { Suspense, use, useId, type Component } from 'react'`, null],
    [`import type { useState } from 'react'`, null],
  ])('%s', (code, expected) => expect(findClientOnly(code)).toEqual(expected))
})
