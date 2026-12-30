import { execFileSync } from 'child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { expect, it } from 'vitest'
import { writeProductionEntry } from '@core/build/production-entry'

it('o servidor pronto roda em produção mesmo com o .env de desenvolvimento', () => {
  const dir = mkdtempSync(join(tmpdir(), 'fluxstack-entry-'))
  try {
    writeFileSync(join(dir, '.env'), 'NODE_ENV=development\n')
    // O import roda antes do corpo: é ele que precisa já ver o valor certo.
    writeFileSync(join(dir, 'lib.js'), 'export const env = process.env.NODE_ENV\n')
    writeFileSync(join(dir, 'index.js'), "import { env } from './lib.js'\nconsole.log(env)\n")
    writeProductionEntry(dir)
    const env: NodeJS.ProcessEnv = { ...process.env }
    delete env.NODE_ENV
    expect(execFileSync('bun', ['index.js'], { cwd: dir, env, encoding: 'utf-8' }).trim()).toBe('production')
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}, 30_000)
