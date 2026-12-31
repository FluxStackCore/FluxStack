// Salvar uma migração com o `bun run dev` ligado. Um `bun --watch` de verdade: é dele que depende religar.
import { spawn } from 'child_process'
import { mkdirSync, mkdtempSync, rmSync, statSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { afterAll, beforeAll, expect, it, vi } from 'vitest'

const root = mkdtempSync(join(tmpdir(), 'fluxstack-dev-migrate-'))
const folder = join(root, 'app/server/db/migrations')
const save = (name: string, sql: string) => writeFileSync(join(folder, name), sql)

mkdirSync(folder, { recursive: true })
save('0001_tarefas.sql', 'CREATE TABLE tasks (id INTEGER PRIMARY KEY);')
const written = () => statSync('core/dev/restart.ts').mtimeMs
const before = written()
const dev = spawn('bun', ['--watch', 'tests/fixtures/dev-migrations.ts', root], {
  stdio: ['ignore', 'pipe', 'inherit'],
})
let output = ''
dev.stdout.on('data', (text: Buffer) => (output += text))

/** Espera o texto sair depois do que já foi lido, e segue dali. */
async function next(text: string) {
  await vi.waitFor(() => expect(output).toContain(text), { timeout: 15_000, interval: 50 })
  output = output.slice(output.indexOf(text) + text.length)
}

beforeAll(() => next('LIGOU'), 20_000)
afterAll(async () => {
  const closed = new Promise((done) => dev.once('close', done))
  dev.kill('SIGKILL')
  await closed
  rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 })
})

it('arquivo novo é aplicado; com erro, corrigir e salvar resolve', async () => {
  save('0002_prazo.sql', 'ALTER TABLE tarefas ADD COLUMN due TEXT;')
  await next('ERRO Migração app/0002_prazo.sql falhou')
  save('0002_prazo.sql', 'ALTER TABLE tasks ADD COLUMN due TEXT;')
  await next('Migração aplicada: app/0002_prazo.sql')
  await next('LIGOU')
}, 60_000)

it('editar uma já aplicada avisa e não religa; salvar sem mudar não diz nada', async () => {
  save('0001_tarefas.sql', 'CREATE TABLE tasks (id INTEGER PRIMARY KEY);')
  await new Promise((done) => setTimeout(done, 500))
  expect(output.trim()).toBe('')
  save('0001_tarefas.sql', 'CREATE TABLE tasks (id INTEGER PRIMARY KEY, title TEXT);')
  await next('AVISO app/server/db/migrations/0001_tarefas.sql já foi aplicada')
  await new Promise((done) => setTimeout(done, 500))
  expect(output).not.toContain('LIGOU')
}, 60_000)

it('religar não regrava nada em core/: o framework vai morar em node_modules, que o `bun --watch` nem vigia', () => {
  expect(written()).toBe(before)
})
