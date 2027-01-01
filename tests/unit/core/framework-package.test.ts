// core/ é também um pacote do npm, `fluxstack` (FluxStackCore/FluxStack#116). Ninguém o usa ainda: o que o prova por
// inteiro é `bun run check:project --package`. Aqui, o que dá para conferir em segundos.
import { execFileSync } from 'node:child_process'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { builtinModules } from 'node:module'
import { join } from 'node:path'
import ts from 'typescript'
import { describe, expect, it } from 'vitest'
import { stripMonorepoPaths } from '@core/templates/create-project'
import { CORE_FLAGS } from '../../../scripts/check-strict'

const ROOT = join(import.meta.dirname, '../../..')
const CORE = join(ROOT, 'core')

interface Manifest {
  name: string
  version: string
  engines: Record<string, string>
  dependencies: Record<string, string>
  devDependencies?: Record<string, string>
  peerDependencies: Record<string, string>
}
const read = (path: string) => JSON.parse(readFileSync(path, 'utf-8')) as Manifest
const pkg = read(join(CORE, 'package.json'))
const root = read(join(ROOT, 'package.json'))

/** O que o pacote leva: tudo de core/, menos o gerador e o `upgrade`, que saem em `create-fluxstack`. */
const sources = readdirSync(CORE, { recursive: true, encoding: 'utf8' })
  .map((name) => name.replaceAll('\\', '/'))
  .filter((name) => !name.startsWith('templates/') && !/(^|\/)(node_modules\/|auto-generated-)/.test(name))
  .filter((name) => statSync(join(CORE, name)).isFile())

/**
 * Os módulos que um arquivo importa ou acha pelo nome. Texto de modelo, que vira arquivo do projeto, não conta, nem o
 * que um `createRequire` de outra pasta (a do projeto) procura.
 */
function modules(file: string, text = readFileSync(file, 'utf-8')): string[] {
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true)
  const found = source.typeReferenceDirectives.map(({ fileName }) => fileName)
  const ownRequire = /^createRequire\(import\.meta\.\w+\)$/
  const requires = new Set(['require'])
  const loads = (callee: string): boolean => {
    const base = callee.replace(/\.resolve$/, '')
    return /^(import|(Bun|import\.meta)\.resolve(Sync)?)$/.test(callee) || requires.has(base) || ownRequire.test(base)
  }
  const visit = (node: ts.Node): void => {
    if (ts.isVariableDeclaration(node) && node.initializer && ownRequire.test(node.initializer.getText())) {
      requires.add(node.name.getText())
    }
    const named =
      ts.isImportDeclaration(node) || ts.isExportDeclaration(node)
        ? node.moduleSpecifier
        : ts.isExternalModuleReference(node)
          ? node.expression
          : ts.isImportTypeNode(node) && ts.isLiteralTypeNode(node.argument)
            ? node.argument.literal
            : ts.isCallExpression(node) && loads(node.expression.getText())
              ? node.arguments[0]
              : undefined
    if (named && ts.isStringLiteralLike(named)) found.push(named.text)
    ts.forEachChild(node, visit)
  }
  visit(source)
  return found
}

it.each([
  "import { z } from 'zod'",
  "export * from 'zod'",
  "import zod = require('zod')",
  "type Z = import('zod').Z",
  "await import('zod')",
  "require.resolve('zod')",
  "import.meta.resolve('zod')",
  "const load = createRequire(import.meta.url); load('zod')",
  "const load = createRequire(import.meta.url); load.resolve('zod')",
  "createRequire(import.meta.url)('zod')",
  '/// <reference types="zod" />',
])('a leitura dos imports do core vê: %s', (code) => {
  expect(modules('x.ts', code)).toEqual(['zod'])
})

const scripts = sources.filter((name) => /\.tsx?$/.test(name))
const imported = new Set(
  scripts
    .flatMap((name) => modules(join(CORE, name)))
    // `/src/index.css`: o CSS do projeto, a partir da raiz do Vite.
    .filter((name) => !/^[./]/.test(name) && !/^(node|bun):|^bun$/.test(name) && !builtinModules.includes(name))
    .map((name) => /^(?:@[^/]+\/)?[^/]+/.exec(name)?.[0] ?? name),
)

describe('core/package.json', () => {
  it('tem a versão do create-fluxstack e pede o mesmo Bun', () => {
    expect(pkg.name).toBe('fluxstack')
    expect(pkg.version, 'mude junto a versão de core/package.json').toBe(root.version)
    expect(pkg.engines).toEqual(root.engines)
  })

  it('declara tudo o que o core importa, e nada além', () => {
    const declared = Object.keys({ ...pkg.dependencies, ...pkg.peerDependencies })
    // Este o core não importa: quem usa é o live-react, que precisa da mesma cópia que as telas do projeto.
    const throughLive = ['@fluxstack/live-client']
    expect([...imported, ...throughLive].sort()).toEqual(declared.sort())
  })

  it('pede as mesmas versões que o projeto', () => {
    const inProject = { ...root.devDependencies, ...root.dependencies }
    // `file:`: a raiz aponta, só nesta máquina, para um pacote que ainda não está no npm.
    const different = Object.entries({ ...pkg.dependencies, ...pkg.peerDependencies })
      .filter(([name, version]) => inProject[name] !== version && !inProject[name]?.startsWith('file:'))
      .map(([name, version]) => `${name}: ${version} em core/, ${inProject[name]} na raiz`)
    expect(different).toEqual([])
  })

  // Duas cópias quebram calado: hooks do React, tipos do Elysia, o registro de tipos do TypeBox, salas do Live.
  it('deixa com o projeto o que só pode ter uma cópia', () => {
    expect(Object.keys(pkg.peerDependencies).sort()).toEqual([
      '@fluxstack/live',
      '@fluxstack/live-client',
      '@fluxstack/live-elysia',
      '@fluxstack/live-react',
      '@sinclair/typebox',
      '@vitejs/plugin-rsc',
      'elysia',
      'react',
      'react-dom',
      'vite',
    ])
  })
})

it('o pacote leva o core inteiro, menos o gerador', () => {
  const output = execFileSync('npm pack --dry-run --json', {
    cwd: CORE,
    encoding: 'utf-8',
    shell: true,
    stdio: ['ignore', 'pipe', 'ignore'],
  })
  const [packed] = Object.values(JSON.parse(output) as Record<string, { files: { path: string }[] }>)
  expect(packed?.files.map(({ path }) => path).sort()).toEqual(sources.sort())
})

it('a licença do pacote é a do repositório', () => {
  const text = (path: string) => readFileSync(path, 'utf-8').replaceAll('\r\n', '\n')
  expect(text(join(CORE, 'LICENSE'))).toBe(text(join(ROOT, 'LICENSE')))
})

// O pacote é TypeScript puro: o `tsc` do projeto confere os arquivos dele com as regras do projeto, e um erro ali a
// pessoa não tem como corrigir. O core precisa passar em regras mais duras que as do modelo.
it('o check:strict é mais rígido que o tsconfig.json do projeto criado', () => {
  const text = stripMonorepoPaths(readFileSync(join(ROOT, 'tsconfig.json'), 'utf-8'))
  const options = (json: unknown) => ts.parseJsonConfigFileContent(json, ts.sys, ROOT).options
  const model = options(ts.parseConfigFileTextToJson('tsconfig.json', text).config)
  const strict = {
    ...options(ts.readConfigFile(join(ROOT, 'tsconfig.json'), ts.sys.readFile).config),
    ...ts.parseCommandLine(CORE_FLAGS).options,
  }
  /** Tudo o que o modelo liga vale também no check:strict; ligar o que ele deixa desligado é ser mais rígido. */
  const looser = Object.entries(model)
    .filter(([name]) => !['paths', 'configFilePath', 'pathsBasePath'].includes(name))
    .filter(([name, value]) => {
      const ours = strict[name]
      return !(JSON.stringify(ours) === JSON.stringify(value) || (value === false && ours === true))
    })
  expect(looser).toEqual([])
  expect(Object.keys(strict).filter((name) => strict[name] === true && model[name] !== true)).toEqual(
    expect.arrayContaining(['exactOptionalPropertyTypes', 'noImplicitOverride', 'noImplicitReturns']),
  )
})
