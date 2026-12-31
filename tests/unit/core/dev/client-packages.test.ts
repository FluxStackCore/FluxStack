// @vitest-environment node
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'fs'
import { dirname, join, resolve } from 'path'
import rsc from '@vitejs/plugin-rsc'
import { createServer, normalizePath, type RunnableDevEnvironment } from 'vite'
import { afterAll, beforeEach, expect, it } from 'vitest'
import { clientPackagesPlugin, findScreens } from '@core/dev/client-packages'

// Dentro do projeto, para achar o React dele.
const CACHE = resolve(__dirname, '../../../../node_modules/.cache')
let project: string
const projects: string[] = []
beforeEach(() => {
  mkdirSync(CACHE, { recursive: true })
  project = normalizePath(mkdtempSync(join(CACHE, 'telas-')))
  projects.push(project)
})
afterAll(() => {
  for (const dir of projects) rmSync(dir, { recursive: true, force: true })
})

const write = (path: string, content: string | object) => {
  mkdirSync(dirname(join(project, path)), { recursive: true })
  writeFileSync(join(project, path), typeof content === 'string' ? content : JSON.stringify(content))
}
const install = (
  name: string,
  files: Record<string, string>,
  manifest: object = { peerDependencies: { react: '*' } },
) => {
  write(`node_modules/${name}/package.json`, { name, ...manifest })
  for (const [file, code] of Object.entries(files)) write(`node_modules/${name}/${file}`, code)
}

it('o que o Vite prepara ao ligar: as telas, e os pacotes de tela que as páginas importam', () => {
  write('package.json', {})
  install('@marca/telas', {
    'index.js': "export * from './esm/Botao.js'",
    'esm/Botao.js': "/* licença */\n'use client';",
  })
  install('tabela', { 'index.js': "'use client'" })
  install('so-servidor', { 'index.js': 'export {}' })
  install('sem-react', { 'index.js': "'use client'" }, {})
  write(
    'app/client/src/pages/index.tsx',
    `import type { Tipo } from 'tabela/tipos'
import '@marca/telas/estilo.css'
import {
  Botao,
} from '@marca/telas'
import { a } from 'so-servidor'
import { b } from 'sem-react'
import { c } from '@server/db'
import { d } from 'nao-instalado'
import { e } from '../components/tela'
export { Tabela } from 'tabela/linhas'
`,
  )
  write('app/client/src/pages/[slug].tsx', "'use client'\nimport { x } from 'so-da-tela'")
  write('app/client/src/pages/acoes.ts', "'use server'\nimport { y } from 'tabela/servidor'")

  expect(findScreens(project)).toEqual({
    entries: ['src/pages/\\[slug\\].tsx'],
    include: ['@marca/telas', 'tabela/linhas'],
  })
  expect(findScreens(project, ['tabela']).include).toEqual(['@marca/telas'])
})

// Como o MUI, o Mantine e o TanStack Query: sem isto, "MantineProvider was not found" e "No QueryClient set" (#161).
it("o arquivo 'use client' que a página usa sai do mesmo pacote montado que a tela usa", async () => {
  write('package.json', {})
  install('telas', {
    'index.js': "export { Provedor } from './esm/Provedor.js'\nexport { Aviso } from './esm/Aviso.js'",
    'esm/Provedor.js': "'use client'\nexport const Provedor = () => null\nexport const interno = () => null",
    'esm/Aviso.js': "import { Icone } from './Icone.js'\nexport const Aviso = () => Icone",
    'esm/Icone.js': "'use client'\nexport const Icone = () => null",
  })
  write('app/client/src/pagina.js', "import { Provedor } from 'telas'\nexport default Provedor")
  const server = await createServer({
    root: join(project, 'app/client'),
    configFile: false,
    logLevel: 'silent',
    server: { middlewareMode: true, ws: false },
    environments: { rsc: { resolve: { noExternal: ['telas'] } } },
    plugins: [rsc({ serverHandler: false }), clientPackagesPlugin(project)],
  })
  try {
    await (server.environments.rsc as RunnableDevEnvironment).runner.import('/src/pagina.js')
    const asked = async (file: string) => {
      const path = encodeURIComponent(`${project}/node_modules/telas/esm/${file}`)
      const url = `\0virtual:vite-rsc/client-in-server-package-proxy/${path}`
      return (await server.environments.client.transformRequest(url))?.code ?? ''
    }
    const provider = await asked('Provedor.js')
    // O mesmo endereço que `import { Provedor } from 'telas'` recebe numa tela.
    expect(provider).toMatch(/export \{ Provedor as Provedor \} from "[^"]*\/deps\/telas\.js\?v=/)
    expect(provider).not.toMatch(/from "[^"]*esm/)
    // Sem nome público: só vem se for desenhado; e o que nem a página conhece vem do arquivo, também montado.
    expect(provider).toContain('lazy0 as interno')
    expect(await asked('Icone.js')).toMatch(/export \{ Icone \} from "[^"]*\/deps\/[^"]*Icone[^"]*\.js\?v=/)
  } finally {
    await server.close()
  }
})
