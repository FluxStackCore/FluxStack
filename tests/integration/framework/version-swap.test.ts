// Troca de versão: os dois servidores ligados juntos por um instante. O que o guia LLMD/resources/deploy.md promete.
import { spawn, type ChildProcess } from 'child_process'
import { mkdtempSync, readFileSync, rmSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

let dir = ''
let running: ChildProcess[] = []
beforeEach(() => void (dir = mkdtempSync(join(tmpdir(), 'fluxstack-troca-'))))
afterEach(async () => {
  await Promise.all(running.map((server) => stop(server, 'SIGKILL')))
  running = []
  rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
})

const stop = (server: ChildProcess, signal: NodeJS.Signals) =>
  new Promise<number | null>((resolve) => {
    if (server.exitCode !== null || server.signalCode !== null) return resolve(server.exitCode)
    server.once('exit', resolve)
    server.kill(signal)
  })
const anyPort = () => 20_000 + Math.floor(Math.random() * 20_000)

async function start(name: string, port = anyPort(), env: Record<string, string> = {}) {
  const server = spawn('bun', ['tests/fixtures/two-servers.ts'], {
    env: {
      ...process.env,
      NODE_ENV: 'development',
      PORT: String(port),
      HOST: '127.0.0.1',
      SHOW_SERVER_BANNER: 'false',
      SERVIDOR: name,
      SQLITE_FILE: join(dir, 'app.sqlite'),
      PASTA_CACHE: join(dir, 'cache'),
      ...env,
    },
  })
  running.push(server)
  let output = ''
  await new Promise<void>((resolve, reject) => {
    const listen = (chunk: Buffer) => {
      output += chunk
      if (output.includes('PRONTO')) resolve()
    }
    server.stdout.on('data', listen)
    server.stderr.on('data', listen)
    server.once('exit', (code) => reject(new Error(`saiu com ${code}: ${output}`)))
  })
  const url = `http://127.0.0.1:${port}`
  return { server, url, get: async (path: string) => (await fetch(url + path)).text() }
}

it('juntos, com o mesmo SQLite e a mesma pasta de cache: login, cache e tarefa agendada valem para os dois', async () => {
  const [old, fresh] = [await start('antigo'), await start('novo')]

  const registered = await fetch(`${old.url}/api/auth/register`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ name: 'Ana', email: 'ana@x.com', password: 'segredo1' }),
  })
  const cookie = registered.headers
    .getSetCookie()
    .map((line) => line.split(';')[0])
    .join('; ')
  const me = await fetch(`${fresh.url}/api/auth/session`, { headers: { cookie } })
  expect(await me.json()).toMatchObject({ user: { name: 'Ana' } })

  await old.get('/preco/10')
  expect([await old.get('/preco'), await fresh.get('/preco')]).toEqual(['{"valor":10}', '{"valor":10}'])
  await old.get('/preco/20')
  expect([await old.get('/preco'), await fresh.get('/preco')]).toEqual(['{"valor":20}', '{"valor":20}'])

  await old.get('/chegou-a-hora')
  await Promise.all([old.get('/acorda'), fresh.get('/acorda')])
  await vi.waitFor(async () => expect(await fresh.get('/rodou')).toContain('quem'), { timeout: 20_000 })
  await new Promise((resolve) => setTimeout(resolve, 2000))
  expect(JSON.parse(await fresh.get('/rodou'))).toHaveLength(1)
}, 120_000)

it.runIf(process.platform === 'linux')(
  'SERVER_REUSE_PORT: um dá lugar ao outro sem o site sair do ar',
  async () => {
    const port = anyPort()
    // Em desenvolvimento, uma porta ocupada é recusada antes de ligar.
    const reuse = {
      SERVER_REUSE_PORT: 'true',
      NODE_ENV: 'production',
      JWT_SECRET: 'j'.repeat(40),
      APP_SESSION_SECRET: 's'.repeat(40),
    }
    const old = await start('antigo', port, reuse)

    const answers: Record<string, number> = {}
    let ended = false
    const visitor = async () => {
      while (!ended) {
        const who = await fetch(`${old.url}/quem`, { headers: { connection: 'close' } }).then(
          (response) => response.text(),
          () => 'falhou',
        )
        answers[who] = (answers[who] ?? 0) + 1
      }
    }
    const visitors = Array.from({ length: 8 }, visitor)
    await new Promise((resolve) => setTimeout(resolve, 500))
    await start('novo', port, reuse)
    await new Promise((resolve) => setTimeout(resolve, 500))
    expect(await stop(old.server, 'SIGTERM')).toBe(0)
    await new Promise((resolve) => setTimeout(resolve, 500))
    ended = true
    await Promise.all(visitors)

    const { falhou = 0, ...served } = answers
    expect(served).toEqual({ antigo: expect.any(Number), novo: expect.any(Number) })
    // As conexões que o Linux já deu ao antigo, e ele ainda não aceitou, só passam ao novo com este ajuste.
    const migrates = readFileSync('/proc/sys/net/ipv4/tcp_migrate_req', 'utf-8').trim() === '1'
    expect(falhou).toBeLessThanOrEqual(migrates ? 0 : 20)
  },
  120_000,
)
