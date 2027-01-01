// @vitest-environment node
import { spawnSync } from 'child_process'
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'fs'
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

it('leva o pacote de build que o servidor importa no topo', () => {
  write('package.json', { dependencies: { tailwindcss: '^4.0.0', vite: '^8.0.0', sharp: '^1.0.0' } })
  install('tailwindcss', '4.1.0')
  install('vite', '8.0.0')
  install('sharp', '1.2.3')
  // O que sobra de um e-mail com `<Tailwind>`: o import fica no topo do servidor pronto.
  write(
    'dist/index.js',
    `import { compile } from "tailwindcss"; const dev = () => import("vite"); const img = () => import("sharp")
     console.log(compile, dev, img)`,
  )

  const module = JSON.stringify(join(process.cwd(), 'core/build/runtime-dependencies.ts'))
  const run = spawnSync(
    'bun',
    [
      '-e',
      `const { runtimeDependencies } = await import(${module})
       console.log(JSON.stringify(runtimeDependencies(['dist'], ['tailwindcss', 'vite', 'sharp'])))`,
    ],
    { cwd: project, encoding: 'utf-8', timeout: 60_000 },
  )
  expect(run.status, run.stderr).toBe(0)
  expect(JSON.parse(run.stdout)).toEqual({ tailwindcss: '4.1.0' })
}, 60_000)

// O nome e a versão sozinhos mandariam buscar no npm: 404, ou o pacote de outra pessoa com o mesmo nome.
it('pacote que não veio do npm continua vindo de onde veio, e os `overrides` valem na imagem', () => {
  rmSync(join(project, 'dist'), { recursive: true, force: true })
  write('package.json', {
    dependencies: {
      local: 'file:../etiqueta',
      repo: 'github:gente/repo#v2',
      apelido: 'npm:de-verdade@^4.0.0',
      comum: '^1.0.0',
    },
    overrides: { fundo: '1.0.9', comum: 'file:./comum.tgz', 'so-no-dev': 'file:../x' },
  })
  install('local', '1.0.0', { main: 'index.js' })
  write('node_modules/local/index.js', 'export const a = 1')
  write('node_modules/local/node_modules/dentro/index.js', 'não vai')
  install('repo', '2.0.0')
  install('apelido', '4.2.0', { name: 'de-verdade' })
  install('comum', '1.5.0')
  write('dist/index.js', 'import "local"; import "repo"; import "apelido"; import "comum"')

  const module = JSON.stringify(join(process.cwd(), 'core/build/runtime-dependencies.ts'))
  const run = spawnSync(
    'bun',
    [
      '-e',
      `const { runtimeManifest } = await import(${module}); console.log(JSON.stringify(runtimeManifest('dist', ['dist'], [])))`,
    ],
    { cwd: project, encoding: 'utf-8', timeout: 60_000 },
  )
  expect(run.status, run.stderr).toBe(0)
  expect(JSON.parse(run.stdout)).toEqual({
    dependencies: {
      apelido: 'npm:de-verdade@4.2.0',
      comum: 'file:./vendor/comum',
      local: 'file:./vendor/local',
      repo: 'github:gente/repo#v2',
    },
    overrides: { fundo: '1.0.9', comum: 'file:./vendor/comum' },
  })
  expect(existsSync(join(project, 'dist/vendor/local/index.js'))).toBe(true)
  expect(existsSync(join(project, 'dist/vendor/local/node_modules'))).toBe(false)
}, 60_000)

it('pacote local com um comando dentro: vai inteiro, sem ser lido como código do projeto', () => {
  write('package.json', {
    dependencies: { ferramenta: 'file:../ferramenta' },
    overrides: { ferramenta: 'file:../ferramenta' },
  })
  install('ferramenta', '1.0.0')
  install('so-dela', '9.9.9')
  write('node_modules/ferramenta/cli.js', '#!/usr/bin/env node\nimport "so-dela"\n')
  write('dist/index.js', '#!/usr/bin/env bun\nimport "ferramenta"\n')
  const module = JSON.stringify(join(process.cwd(), 'core/build/runtime-dependencies.ts'))
  const script = `const { runtimeManifest } = await import(${module}); console.log(JSON.stringify(runtimeManifest('dist', ['dist'], [])))`
  const run = spawnSync('bun', ['-e', script], { cwd: project, encoding: 'utf-8', timeout: 60_000 })
  expect(run.status, run.stderr).toBe(0)
  const local = { ferramenta: 'file:./vendor/ferramenta' }
  expect(JSON.parse(run.stdout)).toEqual({ dependencies: local, overrides: local })
  expect(existsSync(join(project, 'dist/vendor/ferramenta/cli.js'))).toBe(true)
}, 60_000)

it('num monorepo, acha os pacotes na node_modules de cima', () => {
  write('package.json', { workspaces: ['apps/*'] })
  write('apps/loja/package.json', { dependencies: { leitor: '^2.0.0' } })
  install('leitor', '2.1.0')
  write('apps/loja/dist/index.js', 'import { a } from "leitor"; console.log(a)')

  const module = JSON.stringify(join(process.cwd(), 'core/build/runtime-dependencies.ts'))
  const script = `const { runtimeDependencies } = await import(${module})
    console.log(JSON.stringify(runtimeDependencies(['dist'], [])))`
  const cwd = join(project, 'apps/loja')
  const run = spawnSync('bun', ['-e', script], { cwd, encoding: 'utf-8', timeout: 60_000 })
  expect(run.status, run.stderr).toBe(0)
  expect(JSON.parse(run.stdout)).toEqual({ leitor: '2.1.0' })
}, 60_000)
