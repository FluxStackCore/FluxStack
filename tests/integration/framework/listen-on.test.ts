// Onde o servidor atende: PORT=0, e um plugin que escolhe (a janela de um app de desktop).
import { spawn } from 'node:child_process'
import { createServer } from 'node:net'
import { expect, it } from 'vitest'

interface Told {
  port: number
  config: number
  context: number
  told?: { port: number; hostname: string | null; moved: boolean }
  self: string
  lan: string | null
}

const run = (env: Record<string, string>) =>
  new Promise<Told>((resolve, reject) => {
    const child = spawn('bun', ['tests/fixtures/listen-server.ts'], {
      env: { ...process.env, NODE_ENV: 'production', SHOW_SERVER_BANNER: 'false', ...env },
    })
    let output = ''
    child.stdout.on('data', (chunk) => (output += chunk))
    child.stderr.on('data', (chunk) => (output += chunk))
    child.on('exit', () => {
      const line = /^DIZ (.*)$/m.exec(output)?.[1]
      if (line) resolve(JSON.parse(line) as Told)
      else reject(new Error(output))
    })
  })

const busyPort = () =>
  new Promise<{ port: number; free: () => Promise<void> }>((resolve) => {
    const server = createServer().listen(0, '127.0.0.1', () =>
      resolve({
        port: (server.address() as { port: number }).port,
        free: () => new Promise((done) => server.close(() => done())),
      }),
    )
  })

const DEV = { NODE_ENV: 'development' }

it('no dev, a PORT ocupada não atrapalha o plugin que pede outra, ou qualquer uma livre', async () => {
  const { port: taken, free } = await busyPort()
  const other = await busyPort()
  await other.free()
  const asked = await run({
    ...DEV,
    PORT: String(taken),
    DESEJO: JSON.stringify({ hostname: '127.0.0.1', port: other.port }),
  })
  expect([asked.port, asked.self]).toEqual([other.port, 'oi'])
  const moved = await run({ ...DEV, PORT: String(taken), DESEJO: JSON.stringify({ orAnyPort: true }) })
  expect(moved.told?.moved).toBe(true)
  await expect(run({ ...DEV, PORT: String(taken) })).rejects.toThrow('EADDRINUSE')
  await free()
}, 60_000)

// `localhost` são dois endereços: o Bun abria o que estava livre, e quem chamava falava com o programa antigo.
it('localhost ocupado num dos dois endereços está ocupado', async () => {
  const { port: taken, free } = await busyPort()
  const wish = { hostname: 'localhost', port: taken }
  const moved = await run({ PORT: '0', DESEJO: JSON.stringify({ ...wish, orAnyPort: true }) })
  expect([moved.told?.moved, moved.port === taken]).toEqual([true, false])
  await expect(run({ PORT: '0', DESEJO: JSON.stringify(wish) })).rejects.toThrow('EADDRINUSE')
  await free()
}, 60_000)

it('PORT=0: uma porta livre, e quem lê a configuração vê a que saiu', async () => {
  const { port, config, context, self } = await run({ PORT: '0' })
  expect(port).toBeGreaterThan(0)
  expect([config, context, self]).toEqual([port, port, 'oi'])
}, 30_000)

it('sem ninguém pedir nada, em produção atende a rede, na PORT', async () => {
  const { port: wanted, free } = await busyPort()
  await free()
  const { port, self, lan } = await run({ PORT: String(wanted) })
  expect([port, self]).toEqual([wanted, 'oi'])
  if (lan !== null) expect(lan).toBe('oi')
}, 30_000)

it('um plugin pede só este computador: a rede não o alcança', async () => {
  const { port, told, self, lan } = await run({ PORT: '0', DESEJO: JSON.stringify({ hostname: '127.0.0.1' }) })
  expect(told).toEqual({ port, hostname: '127.0.0.1', moved: false })
  expect(self).toBe('oi')
  if (lan !== null) expect(lan).toBe('não')
}, 30_000)

it('a porta pedida está ocupada: outra livre, e o plugin fica sabendo; livre, é ela', async () => {
  const { port: wanted, free } = await busyPort()
  const DESEJO = JSON.stringify({ hostname: '127.0.0.1', port: wanted, orAnyPort: true })
  const moved = await run({ PORT: '3999', DESEJO })
  expect(moved.port).not.toBe(wanted)
  expect(moved.told).toEqual({ port: moved.port, hostname: '127.0.0.1', moved: true })
  expect(moved.self).toBe('oi')
  await free()
  expect((await run({ PORT: '3999', DESEJO })).told).toEqual({ port: wanted, hostname: '127.0.0.1', moved: false })
}, 30_000)
