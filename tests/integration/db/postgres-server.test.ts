// Servidores de verdade no mesmo Postgres: ligando juntos, dividindo a fila, e com o banco caindo ao ligar e no meio.
// O que LLMD/resources/database.md promete para `--db postgres`.
import { spawn, type ChildProcess } from 'child_process'
import { readdirSync } from 'fs'
import { createConnection, createServer, type Server, type Socket } from 'net'
import { afterAll, afterEach, expect, vi } from 'vitest'
import { dropDatabases, freshDatabase, itPostgres, postgresIsRequiredInCi, query } from '../../fixtures/postgres'

let running: ChildProcess[] = []
afterEach(async () => {
  await Promise.all(running.map((server) => stop(server, 'SIGKILL')))
  running = []
})
afterAll(dropDatabases)
postgresIsRequiredInCi()

const stop = (server: ChildProcess, signal: NodeJS.Signals) =>
  new Promise<number | null>((resolve) => {
    if (server.exitCode !== null || server.signalCode !== null) return resolve(server.exitCode)
    server.once('exit', resolve)
    server.kill(signal)
  })

/** Uma porta livre agora. */
const freePort = () =>
  new Promise<number>((resolve) => {
    const probe = createServer().listen(0, '127.0.0.1', () => {
      const address = probe.address()
      probe.close(() => resolve(typeof address === 'object' && address ? address.port : 0))
    })
  })

interface Started {
  status: number | null
  output: () => string
  url: string
  get(path: string, headers?: Record<string, string>): Promise<{ status: number; body: unknown }>
  post(path: string, body: unknown): Promise<{ status: number; body: unknown; cookie: string }>
}

/** Liga um servidor e espera ele atender, ou sair. */
async function start(name: string, databaseUrl: string): Promise<Started> {
  const port = await freePort()
  const server = spawn('bun', ['tests/fixtures/postgres-server.ts'], {
    env: {
      ...process.env,
      NODE_ENV: 'development',
      PORT: String(port),
      HOST: '127.0.0.1',
      SHOW_SERVER_BANNER: 'false',
      SERVIDOR: name,
      DATABASE_URL: databaseUrl,
    },
  })
  running.push(server)
  let output = ''
  const status = await new Promise<number | null>((resolve) => {
    const listen = (chunk: Buffer) => {
      output += chunk
      if (output.includes('PRONTO')) resolve(null)
    }
    server.stdout.on('data', listen)
    server.stderr.on('data', listen)
    server.once('exit', resolve)
  })
  const url = `http://127.0.0.1:${port}`
  const answer = async (response: Response) => ({
    status: response.status,
    body: (await response.json().catch(() => null)) as unknown,
  })
  return {
    status,
    output: () => output,
    url,
    get: async (path, headers = {}) => answer(await fetch(url + path, { headers })),
    post: async (path, body) => {
      const response = await fetch(url + path, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      })
      const cookie = response.headers
        .getSetCookie()
        .map((line) => line.split(';')[0])
        .join('; ')
      return { ...(await answer(response)), cookie }
    },
  }
}

interface Ran {
  tarefa: number
  quem: string
  de: string
  ate: string
}
const RAN_TABLE = 'CREATE TABLE rodou (tarefa INTEGER, quem TEXT, de BIGINT, ate BIGINT)'
const ran = (url: string) => query<Ran>(url, 'SELECT * FROM rodou ORDER BY de, ate')

itPostgres(
  'seis servidores ligam juntos num banco novo e dividem a fila: cada tarefa roda uma vez',
  async () => {
    const url = freshDatabase()
    query(url, RAN_TABLE)
    const servers = await Promise.all(Array.from({ length: 6 }, (_, index) => start(`s${index + 1}`, url)))
    expect(servers.map((server) => [server.status, server.output().includes('PRONTO')])).toEqual(
      Array(6).fill([null, true]),
    )
    // As migrações do app, com os seis ligando ao mesmo tempo: cada arquivo foi aplicado uma vez só.
    const files = readdirSync('app/server/db/postgres/migrations')
      .filter((file) => file.endsWith('.sql'))
      .sort()
      .map((file) => `app/${file}`)
    expect(query(url, 'SELECT name FROM migrations ORDER BY name')).toEqual(files.map((name) => ({ name })))
    const logs = servers.map((server) => server.output()).join('\n')
    expect(files.map((name) => logs.split(`Migração aplicada: ${name}`).length - 1)).toEqual(files.map(() => 1))

    const [first, second] = servers
    // Cada um põe a sua parte na fila, e com isso todos olham para ela: 300 comuns e 24 das que rodam uma de cada vez.
    await Promise.all(
      servers.flatMap((server, index) => [
        server.get(`/enfileira/${index * 50}/${index * 50 + 50}`),
        server.get(`/enfileira/${10_000 + index * 4}/${10_004 + index * 4}`),
      ]),
    )
    await vi.waitFor(() => expect(ran(url)).toHaveLength(324), { timeout: 60_000, interval: 500 })
    // Tempo para uma segunda entrega aparecer, se houvesse.
    await new Promise((resolve) => setTimeout(resolve, 1500))
    const rows = ran(url)
    const tasks = rows.map((row) => row.tarefa).sort((a, b) => a - b)
    expect(tasks).toEqual([
      ...Array.from({ length: 300 }, (_, n) => n),
      ...Array.from({ length: 24 }, (_, n) => 10_000 + n),
    ])
    expect(new Set(rows.map((row) => row.quem)).size).toBeGreaterThan(1)
    // Da fila só sobra a agendada, marcada uma vez, e não uma por servidor.
    expect(query(url, 'SELECT name, cron FROM jobs')).toEqual([{ name: 'agendada', cron: '0 3 1 1 *' }])

    // `single`: entre todos os servidores, uma de cada vez.
    const singles = rows.filter((row) => row.tarefa >= 10_000)
    const overlaps = singles.filter((row, index) => index > 0 && Number(row.de) < Number(singles[index - 1]?.ate))
    expect(overlaps).toEqual([])

    // A conta criada num servidor entra em outro, e a sessão vale nos dois.
    const ana = { name: 'Ana', email: 'ana@x.com', password: 'segredo1' }
    const registered = await first?.post('/api/auth/register', ana)
    expect(registered?.status).toBe(201)
    const session = await second?.get('/api/auth/session', { cookie: registered?.cookie ?? '' })
    expect(session?.body).toMatchObject({ user: { name: 'Ana' } })
    expect((await second?.post('/api/auth/login', ana))?.status).toBe(200)
    expect((await second?.post('/api/auth/register', ana))?.status).toBe(422)
  },
  180_000,
)

itPostgres(
  'banco fora do ar ao ligar: o servidor não liga, e diz por quê sem mostrar a senha',
  async () => {
    const url = new URL(freshDatabase())
    url.port = String(await freePort())
    url.password = 'senha-do-teste'
    const server = await start('sem-banco', url.href)
    expect(server.status).toBe(1)
    expect(server.output()).toContain(`Não foi possível conectar ao Postgres em ${url.hostname}:${url.port}`)
    expect(server.output()).not.toContain('senha-do-teste')
  },
  60_000,
)

/** Um caminho até o Postgres que o teste corta e religa: é o banco caindo e voltando. */
async function gateway(target: URL) {
  const sockets = new Set<Socket>()
  let server: Server | undefined
  const port = await freePort()
  const open = () =>
    new Promise<void>((resolve) => {
      server = createServer((client) => {
        const upstream = createConnection(Number(target.port), target.hostname)
        for (const socket of [client, upstream]) {
          sockets.add(socket)
          socket.on('error', () => {})
          socket.on('close', () => sockets.delete(socket))
        }
        client.pipe(upstream).pipe(client)
      }).listen(port, '127.0.0.1', resolve)
    })
  const close = () =>
    new Promise<void>((resolve) => {
      server?.close(() => resolve())
      for (const socket of sockets) socket.destroy()
    })
  await open()
  const url = new URL(target)
  url.hostname = '127.0.0.1'
  url.port = String(port)
  return { url: url.href, open, close }
}

itPostgres(
  'banco cai no meio e volta: /api/ready avisa, o login falha com 5xx, e tudo retoma sem reiniciar',
  async () => {
    const direct = freshDatabase()
    query(direct, RAN_TABLE)
    const database = await gateway(new URL(direct))
    const server = await start('s1', database.url)
    expect(server.status).toBeNull()
    const ana = { name: 'Ana', email: 'ana@x.com', password: 'segredo1' }
    const registered = await server.post('/api/auth/register', ana)
    expect(registered.status).toBe(201)
    expect(await server.get('/api/ready')).toEqual({ status: 200, body: { status: 'ready', checks: { banco: 'ok' } } })

    await database.close()
    expect(await server.get('/api/ready')).toEqual({
      status: 503,
      body: { success: false, error: 'NotReady', checks: { banco: 'failed' } },
    })
    // O processo continua vivo, e o que não usa o banco continua respondendo.
    expect((await server.get('/api/health')).status).toBe(200)
    expect((await server.get('/quem')).status).toBe(200)
    const login = await server.post('/api/auth/login', ana)
    expect(login.status, JSON.stringify(login.body)).toBe(500)
    expect(login.body).toMatchObject({ success: false })
    expect(JSON.stringify(login.body)).not.toMatch(/segredo|postgres:\/\//)

    await database.open()
    await vi.waitFor(async () => expect((await server.get('/api/ready')).status).toBe(200), {
      timeout: 20_000,
      interval: 300,
    })
    expect(server.output()).toContain('/api/ready: "banco" falhou')
    expect(server.output()).toContain('/api/ready: "banco" voltou')
    // Quem estava logada continua, e a fila volta a andar sozinha.
    const session = await server.get('/api/auth/session', { cookie: registered.cookie })
    expect(session.body).toMatchObject({ user: { name: 'Ana' } })
    expect((await server.post('/api/auth/login', ana)).status).toBe(200)
    await server.get('/enfileira/0/3')
    await vi.waitFor(() => expect(ran(direct)).toHaveLength(3), { timeout: 30_000, interval: 500 })
  },
  120_000,
)
