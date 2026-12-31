// "Esqueci a senha", troca de e-mail e `make:admin` com `--db sqlite` (#123): cada passo num processo, sobre o mesmo banco.
import { spawnSync } from 'child_process'
import { mkdtempSync, rmSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { afterAll, beforeAll, expect, it } from 'vitest'

const dir = mkdtempSync(join(tmpdir(), 'fluxstack-emails-'))
const env = { ...process.env, NODE_ENV: 'development', APP_URL: '', PORT: '4720', SQLITE_FILE: join(dir, 'app.sqlite') }
afterAll(() => rmSync(dir, { recursive: true, force: true }))

function bun(...args: string[]) {
  const { stdout, stderr, status } = spawnSync('bun', args, { env, encoding: 'utf-8' })
  return { output: stdout + stderr, status }
}
function phase(...args: string[]) {
  const { output, status } = bun('tests/fixtures/sqlite-emails.ts', ...args)
  expect(status, output).toBe(0)
  const [, result] = /^RESULTADO (.*)$/m.exec(output) ?? []
  const [, token] = /http:\/\/localhost:4720\/entrar\/[\w-]+\?token=([\w-]{43})$/m.exec(output) ?? []
  return { result: result && JSON.parse(result), token: token ?? '' }
}

beforeAll(() => void phase('antiga'))

it('a conta da 1.25 recebe a coluna nova, e o pedido e o link passam por reinícios', () => {
  expect(phase('pede').result).toMatchObject({ email: 'ana@x.com', emailVerified: false })
  const { token } = phase('manda')
  expect(phase('usa', token).result).toEqual({
    trocas: 1,
    entrou: true,
    deAntes: [false, false],
    confirmado: true,
    leituraVelha: false,
    emailDeOutra: 'AuthValidationError',
    codigoNoBanco: false,
  })
  phase('troca')
  expect(phase('confirma', phase('manda').token).result).toEqual([{ ok: true, email: 'nova@x.com' }, true, false])
}, 90_000)

it('make:admin sem terminal: só com --yes, e só numa conta de e-mail confirmado', () => {
  const make = (...args: string[]) => bun('core/cli/index.ts', 'make:admin', ...args)
  // Bia nunca confirmou o e-mail: qualquer um pode ter criado a conta.
  expect(make('bia@x.com', '--yes')).toMatchObject({ status: 1, output: expect.stringContaining('nobody confirmed') })
  expect(make('nova@x.com')).toMatchObject({
    status: 1,
    output: expect.stringMatching(/Ana <nova@x\.com>, created .*--yes/),
  })
  expect(make('nova@x.com', '--yes')).toMatchObject({ status: 0, output: expect.stringContaining('is now an admin') })
  expect(make('NOVA@x.com')).toMatchObject({ status: 0, output: expect.stringContaining('already an admin') })
  expect(make('ninguem@x.com')).toMatchObject({ status: 1, output: expect.stringContaining('no account') })
}, 60_000)
