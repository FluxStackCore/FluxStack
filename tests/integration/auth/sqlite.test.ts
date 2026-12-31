// Contas e sessões de `create-fluxstack --db sqlite`: passam de um processo para o outro.
import { execFileSync, spawn } from 'child_process'
import { once } from 'events'
import { mkdtempSync, rmSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { afterAll, expect, it } from 'vitest'

const dir = mkdtempSync(join(tmpdir(), 'fluxstack-sqlite-'))
afterAll(() => rmSync(dir, { recursive: true, force: true }))

function run(...args: string[]) {
  const env = { ...process.env, NODE_ENV: 'development', SQLITE_FILE: join(dir, 'novo', 'app.sqlite') }
  const output = execFileSync('bun', ['tests/fixtures/sqlite-accounts.ts', ...args], { env, encoding: 'utf-8' })
  return JSON.parse(output.trim().split('\n').at(-1) ?? '')
}

it('a conta e o login continuam depois de reiniciar', () => {
  const before = run('antes')
  expect(before.name).toBe('Ana')
  expect(run('depois', before.cookie)).toEqual({
    continuaLogada: 'Ana',
    senhaCerta: true,
    senhaErrada: false,
    emailRepetido: false,
    papel: ['user'],
    senhaNoBanco: false,
    contagem: 5,
    vencida: null,
    sobrou: [{ a: 1 }, null],
    papelNovo: ['admin'],
    senhaTrocada: [null, true],
    depoisDeEncerrar: null,
  })
}, 60_000)

it('banco novo que outro servidor está criando: espera a vez', async () => {
  const env = { ...process.env, NODE_ENV: 'development', SQLITE_FILE: join(dir, 'disputado.sqlite') }
  const other = spawn('bun', ['tests/fixtures/sqlite-open.ts', 'segura'], { env })
  await once(other.stdout, 'data')
  const output = execFileSync('bun', ['tests/fixtures/sqlite-open.ts', 'abre'], { env, encoding: 'utf-8' })
  expect(output.trim()).toBe('wal 0')
}, 60_000)
