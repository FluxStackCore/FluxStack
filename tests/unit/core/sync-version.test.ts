// @vitest-environment node
// O build do repositório do framework confere a versão toda vez. Com ela já certa, não regrava um arquivo de core/.
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterAll, expect, it } from 'vitest'

const dir = mkdtempSync(join(tmpdir(), 'fluxstack-versao-'))
afterAll(() => rmSync(dir, { recursive: true, force: true }))

// O arquivo de verdade é vizinho do módulo, esteja o framework onde estiver: o teste grava noutro, para não o regravar.
const file = join(dir, 'version.ts')
const real = resolve('core/utils/version.ts')
const sync = (version: string) => {
  writeFileSync(join(dir, 'package.json'), JSON.stringify({ name: 'create-fluxstack', version }))
  const module = JSON.stringify(resolve('core/utils/sync-version.ts'))
  const script = `(await import(${module})).syncVersion(true, ${JSON.stringify(file)})`
  execFileSync('bun', ['-e', script], { cwd: dir, timeout: 50_000 })
}

it('grava a versão do package.json, e só de novo quando ela muda', () => {
  const before = readFileSync(real, 'utf-8')
  sync('9.9.9')
  expect(readFileSync(file, 'utf-8')).toContain("FLUXSTACK_VERSION = '9.9.9'")
  const written = statSync(file).mtimeMs
  sync('9.9.9')
  expect(statSync(file).mtimeMs).toBe(written)
  sync('9.9.10')
  expect(readFileSync(file, 'utf-8')).toContain("FLUXSTACK_VERSION = '9.9.10'")
  expect(readFileSync(real, 'utf-8')).toBe(before)
}, 60_000)
