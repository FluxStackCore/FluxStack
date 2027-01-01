#!/usr/bin/env bun
// O projeto criado pede o pacote `fluxstack` ao npm, e a versão deste commit ainda não está lá. Isto põe no projeto o
// pacote montado daqui, em .tgz:
//
//   bun create-fluxstack.ts ../meu-app --no-install
//   bun scripts/local-framework.ts ../meu-app

import { copyFileSync, cpSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { basename, join, resolve } from 'path'

const CORE = join(import.meta.dir, '..', 'core')

export interface Manifest {
  name?: string
  version?: string
  dependencies?: Record<string, string>
  devDependencies?: Record<string, string>
  overrides?: Record<string, string>
  fluxstack?: Record<string, unknown>
}

export const readManifest = (dir: string) => JSON.parse(readFileSync(join(dir, 'package.json'), 'utf-8')) as Manifest
export const writeManifest = (dir: string, manifest: Manifest) =>
  writeFileSync(join(dir, 'package.json'), `${JSON.stringify(manifest, null, 2)}\n`)

/** Monta o pacote `fluxstack` em `to`, com a versão de core/ ou, para ensaiar uma atualização, com outra. */
export function packFramework(to: string, version?: string): string {
  const copy = version ? mkdtempSync(join(tmpdir(), 'fluxstack-pacote-')) : undefined
  try {
    if (copy && version) {
      cpSync(CORE, copy, { recursive: true, filter: (path) => basename(path) !== 'node_modules' })
      writeManifest(copy, { ...readManifest(copy), version })
      const file = join(copy, 'utils', 'version.ts')
      writeFileSync(file, readFileSync(file, 'utf-8').replace(/'\d+\.\d+\.\d+[^']*'/, `'${version}'`))
    }
    const { exitCode, stderr } = Bun.spawnSync(['bun', 'pm', 'pack', '--destination', to], { cwd: copy ?? CORE })
    if (exitCode !== 0) throw new Error(`bun pm pack de core/ falhou\n${stderr}`)
  } finally {
    if (copy) rmSync(copy, { recursive: true, force: true })
  }
  const wanted = `fluxstack-${version ?? readManifest(CORE).version}.tgz`
  if (!readdirSync(to).includes(wanted)) throw new Error(`bun pm pack não gerou ${wanted}`)
  return join(to, wanted)
}

/**
 * Os pacotes locais (nome → .tgz) ficam dentro do projeto, para a imagem da raiz os ter, e o package.json aponta para
 * eles. Os que outros pacotes também pedem entram em `overrides`: sem isso viriam duas cópias, uma delas do npm.
 */
export function addLocalPackages(project: string, packages: Record<string, string>): void {
  const manifest = readManifest(project)
  for (const [name, file] of Object.entries(packages)) {
    copyFileSync(file, join(project, basename(file)))
    const local = `file:./${basename(file)}`
    if (manifest.dependencies && name in manifest.dependencies) manifest.dependencies[name] = local
    if (name !== 'fluxstack') manifest.overrides = { ...manifest.overrides, [name]: local }
  }
  writeManifest(project, manifest)

  const dockerfile = join(project, 'Dockerfile')
  const original = readFileSync(dockerfile, 'utf-8')
  const changed = original.replace('COPY package.json ', 'COPY *.tgz package.json ')
  if (changed === original) throw new Error('O Dockerfile da raiz mudou: não achei onde ele copia o package.json')
  writeFileSync(dockerfile, changed)
}

if (import.meta.main) {
  const project = resolve(process.argv[2] ?? '')
  if (!readManifest(project).dependencies?.fluxstack) throw new Error(`${project} não pede o pacote fluxstack`)
  addLocalPackages(project, { fluxstack: packFramework(project) })
  const { exitCode } = Bun.spawnSync(['bun', 'install'], { cwd: project, stdio: ['ignore', 'inherit', 'inherit'] })
  process.exit(exitCode)
}
