// Com o framework em node_modules, o `bun --watch` não vigia nenhum arquivo dele: regravar o próprio módulo, como
// antes, deixaria de religar o servidor (FluxStackCore/FluxStack#116). O `bun --watch` de verdade está em
// tests/integration/db/dev-migrations.test.ts.
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { afterEach, expect, it } from 'vitest'
import { watchRestart } from '@core/dev/restart'

const root = mkdtempSync(join(tmpdir(), 'fluxstack-religar-'))
afterEach(() => rmSync(root, { recursive: true, force: true }))

it('religar regrava um arquivo do projeto, fora do Git', async () => {
  const restart = await watchRestart(root)
  const file = join(root, '.fluxstack/restart.ts')
  expect(readFileSync(join(root, '.fluxstack/.gitignore'), 'utf-8')).toBe('*\n')
  expect(existsSync(file)).toBe(true)
  rmSync(file)
  restart()
  expect(existsSync(file)).toBe(true)
})
