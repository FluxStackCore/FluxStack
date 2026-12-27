// @vitest-environment node
import { spawnSync } from 'child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { dirname, join } from 'path'
import { afterAll, expect, it } from 'vitest'

const project = mkdtempSync(join(tmpdir(), 'fluxstack-deps-'))
afterAll(() => rmSync(project, { recursive: true, force: true }))

const write = (path: string, content: string | object) => {
  mkdirSync(dirname(join(project, path)), { recursive: true })
  writeFileSync(join(project, path), typeof content === 'string' ? content : JSON.stringify(content))
}
const install = (name: string, version: string, extra = {}) =>
  write(`node_modules/${name}/package.json`, { name, version, ...extra })

it('leva só o que o build importa, na versão instalada', () => {
  write('package.json', {
    dependencies: { sharp: '^1.0.0', 'react-icons': '^5.0.0', vite: '^8.0.0', leitor: '^2.0.0', nativo: '^3.0.0' },
  })
  install('sharp', '1.2.3')
  install('react-icons', '5.0.0')
  install('vite', '8.0.0')
  install('leitor', '2.1.0', { peerDependencies: { nativo: '*', 'nao-instalado': '*' } })
  install('nativo', '3.3.3')
  install('@escopo/lib', '0.1.0')
  write(
    'dist/index.js',
    `import sharp from "sharp"; import { a } from "leitor/sub"; import fs from "fs"; import { Database } from "bun:sqlite"
     import "node:path"; import "./outro.js"; const dev = () => import("vite"); console.log(sharp, a, fs, Database, dev)`,
  )
  write('cliente/rsc/index.js', 'import { b } from "@escopo/lib"; console.log(b)')
  write('cliente/client/app.js', 'import "react-icons"')

  const module = JSON.stringify(join(process.cwd(), 'core/build/runtime-dependencies.ts'))
  const run = spawnSync(
    'bun',
    [
      '-e',
      `const { runtimeDependencies } = await import(${module})
       console.log(JSON.stringify(runtimeDependencies(['dist', 'cliente/rsc', 'cliente/ssr'], ['vite'])))`,
    ],
    { cwd: project, encoding: 'utf-8', timeout: 60_000 },
  )
  expect(run.status, run.stderr).toBe(0)
  expect(JSON.parse(run.stdout)).toEqual({
    '@escopo/lib': '0.1.0',
    leitor: '2.1.0',
    nativo: '3.3.3', // peer que o projeto declarou: o leitor precisa dele
    sharp: '1.2.3',
  })
}, 60_000)
