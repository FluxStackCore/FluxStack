// O processo de verdade: queda no meio de uma tarefa e desligamento com trabalho em andamento.
import { spawn } from 'child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { freePort } from '../../fixtures/free-port'

let dir = ''
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'fluxstack-tarefas-'))
  writeFileSync(join(dir, 'notas'), '')
})
afterEach(() => rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }))
const notes = () => readFileSync(join(dir, 'notas'), 'utf8').trim().split('\n')

async function start(env: Record<string, string> = {}) {
  const port = await freePort()
  const server = spawn('bun', ['tests/fixtures/background-server.ts'], {
    env: {
      ...process.env,
      NODE_ENV: 'development',
      PORT: String(port),
      HOST: '127.0.0.1',
      SHOW_SERVER_BANNER: 'false',
      SQLITE_FILE: join(dir, 'app.sqlite'),
      NOTES_FILE: join(dir, 'notas'),
      ...env,
    },
  })
  const exited = new Promise<number | null>((resolve) => server.once('exit', (code) => resolve(code)))
  let output = ''
  await new Promise<void>((resolve, reject) => {
    const listen = (chunk: Buffer) => {
      output += chunk
      if (output.includes('PRONTO')) resolve()
    }
    server.stdout.on('data', listen)
    server.stderr.on('data', listen)
    void exited.then((code) => reject(new Error(`saiu com ${code}: ${output}`)))
  })
  return { exited, get: (path: string) => fetch(`http://127.0.0.1:${port}/api${path}`).catch(() => null) }
}

it('queda no meio: a tarefa volta quando o servidor liga de novo', async () => {
  const first = await start()
  await first.get('/tarefa/300')
  await vi.waitFor(() => expect(notes()).toEqual(['começou 1']), 5000)
  await first.get('/queda')
  await first.exited
  const second = await start({ LEASE_EXPIRED: '1' })
  await vi.waitFor(() => expect(notes()).toEqual(['começou 1', 'começou 2', 'terminou 2']), 5000)
  await second.get('/para')
  expect(await second.exited).toBe(0)
}, 60_000)

it('desligamento espera a tarefa e o after() que estão no meio', async () => {
  const server = await start()
  await server.get('/tarefa/800')
  await vi.waitFor(() => expect(notes()).toEqual(['começou 1']), 5000)
  await server.get('/after')
  await server.get('/para')
  expect(await server.exited).toBe(0)
  expect(notes()).toEqual(['começou 1', 'after', 'terminou 1'])
}, 60_000)

it('tarefa mais longa que o prazo: sai na hora e ela recomeça no próximo servidor, sem esperar', async () => {
  const first = await start({ SHUTDOWN_TIMEOUT_MS: '2000' })
  await first.get('/tarefa/6000')
  await vi.waitFor(() => expect(notes()).toEqual(['começou 1']), 5000)
  const began = Date.now()
  await first.get('/para')
  expect(await first.exited).toBe(0)
  expect(Date.now() - began).toBeLessThan(4000)
  const second = await start()
  await vi.waitFor(() => expect(notes()).toEqual(['começou 1', 'começou 1']), 5000)
  await second.get('/queda')
  await second.exited
}, 60_000)
