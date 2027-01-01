// @vitest-environment node
// O build do repositório do framework confere a versão toda vez. Com ela já certa, não regrava um arquivo de core/.
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterAll, expect, it } from 'vitest'

const dir = mkdtempSync(join(tmpdir(), 'fluxstack-versao-'))
afterAll(() => rmSync(dir, { recursive: true, force: true }))

const file = join(dir, 'core/utils/version.ts')
const sync = (version: string) => {
  writeFileSync(join(dir, 'package.json'), JSON.stringify({ name: 'create-fluxstack', version }))
  const script = `(await import(${JSON.stringify(resolve('core/utils/sync-version.ts'))})).syncVersion(true)`
  execFileSync('bun', ['-e', script], { cwd: dir, timeout: 50_000 })
}

it('grava a versão do package.json, e só de novo quando ela muda', () => {
  mkdirSync(join(dir, 'core/utils'), { recursive: true })
  sync('9.9.9')
  expect(readFileSync(file, 'utf-8')).toContain("FLUXSTACK_VERSION = '9.9.9'")
  const written = statSync(file).mtimeMs
  sync('9.9.9')
  expect(statSync(file).mtimeMs).toBe(written)
  sync('9.9.10')
  expect(readFileSync(file, 'utf-8')).toContain("FLUXSTACK_VERSION = '9.9.10'")
}, 60_000)
