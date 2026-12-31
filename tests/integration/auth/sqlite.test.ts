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

// O padrão do SQLite espera o disco a cada gravação, com o servidor inteiro parado.
it('com WAL, gravar não espera o disco', () => {
  const script = `const { db } = await import(${JSON.stringify(join(process.cwd(), 'app/server/db/index.ts'))})
    console.log(JSON.stringify([db().query('PRAGMA synchronous').get(), db().query('PRAGMA journal_mode').get()]))
    db().close()`
  const env = { ...process.env, SQLITE_FILE: join(mkdtempSync(join(tmpdir(), 'flux-sync-')), 'x.sqlite') }
  const output = execFileSync('bun', ['-e', script], { encoding: 'utf-8', env })
  expect(output).toContain('[{"synchronous":1},{"journal_mode":"wal"}]')
})

it('banco novo que outro servidor está criando: espera a vez', async () => {
  const env = { ...process.env, NODE_ENV: 'development', SQLITE_FILE: join(dir, 'disputado.sqlite') }
  const other = spawn('bun', ['tests/fixtures/sqlite-open.ts', 'segura'], { env })
  const closed = once(other, 'exit')
  await once(other.stdout, 'data')
  const output = execFileSync('bun', ['tests/fixtures/sqlite-open.ts', 'abre'], { env, encoding: 'utf-8' })
  expect(output.trim().split('\n').at(-1)).toBe('wal 0')
  // No Windows, a pasta não pode ser apagada enquanto o outro processo tem o banco aberto.
  await closed
}, 60_000)
