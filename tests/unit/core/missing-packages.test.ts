// Só a pasta dist/ no servidor, sem `bun install`: o site ligava, /api/ready dizia "ready" e /entrar respondia 500.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { checkPackages, missingPackages } from '@core/server/missing-packages'
import { ready } from '@core/server/ready'
import { serverLog } from '@core/utils/server-log'

let root = ''
let dist = ''
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'pacotes-'))
  dist = join(root, 'dist')
  mkdirSync(dist)
})
afterEach(() => {
  vi.restoreAllMocks()
  rmSync(root, { recursive: true, force: true })
})

const needs = (...names: string[]) =>
  writeFileSync(
    join(dist, 'package.json'),
    JSON.stringify({ dependencies: Object.fromEntries(names.map((n) => [n, '1.0.0'])) }),
  )
function install(dir: string, name: string) {
  mkdirSync(join(dir, 'node_modules', name), { recursive: true })
  writeFileSync(join(dir, 'node_modules', name, 'package.json'), '{}')
}

it('acha o pacote em dist/ e no projeto em volta, e lista o que falta', () => {
  needs('elysia', '@sinclair/typebox', 'react')
  install(dist, 'elysia')
  install(root, '@sinclair/typebox')
  expect(missingPackages(dist)).toEqual(['react'])
})

it('com tudo instalado, sem dependências ou sem package.json, não muda nada', async () => {
  const error = vi.spyOn(serverLog, 'error').mockImplementation(() => {})
  checkPackages(dist)
  needs()
  checkPackages(dist)
  needs('elysia')
  install(dist, 'elysia')
  checkPackages(dist)
  expect(error).not.toHaveBeenCalled()
  expect(await ready.report()).toEqual({ ready: true, checks: {} })
})

it('faltando pacote: o log diz qual e o comando, e o servidor não se diz pronto', async () => {
  const error = vi.spyOn(serverLog, 'error').mockImplementation(() => {})
  needs('@sinclair/typebox')
  checkPackages(dist)
  expect(error.mock.calls[0]?.[0]).toContain('@sinclair/typebox')
  expect(error.mock.calls[0]?.[0]).toContain(`bun install --production\` em ${dist}`)
  expect(await ready.report()).toEqual({ ready: false, checks: { pacotes: 'failed' } })
})
