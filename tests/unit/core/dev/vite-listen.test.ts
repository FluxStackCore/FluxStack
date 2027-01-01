// @vitest-environment node
// Com uma página aberta, o navegador bate na porta do Vite sem parar enquanto o dev religa. Uma conexão que caía no
// servidor de teste do Vite (o que confere se a porta está livre) prendia o `bun run dev` para sempre.
import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { createServer as createTcpServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { createServer, type Plugin } from 'vite'
import { viteListenPlugin } from '@core/dev/vite-listen'

let root = ''
let port = 0

beforeEach(async () => {
  root = mkdtempSync(join(tmpdir(), 'vite-porta-'))
  port = await new Promise((done) => {
    const probe = createTcpServer().listen(0, '127.0.0.1', () => {
      const address = probe.address()
      probe.close(() => done(typeof address === 'object' && address ? address.port : 0))
    })
  })
})
afterEach(() => rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }))

it('o Vite liga, e religa, com abas batendo na porta', () => {
  const output = execFileSync('bun', [resolve('tests/fixtures/vite-listen.ts'), root, String(port)], {
    encoding: 'utf-8',
    timeout: 30_000,
  })
  expect(output.trim()).toBe(`LIGOU http://localhost:${port}/`)
}, 40_000)

it.each(['localhost', '127.0.0.1', '0.0.0.0', '::', true])(
  'com host %s, os endereços são os que o Vite diria',
  async (host) => {
    const urls = async (plugins: Plugin[]) => {
      const server = await createServer({
        root,
        base: '/loja/',
        configFile: false,
        logLevel: 'silent',
        server: { port, host, strictPort: true },
        plugins,
      })
      await server.listen()
      const found = server.resolvedUrls
      await server.close()
      return { local: found?.local, network: found?.network }
    }
    expect(await urls([viteListenPlugin()])).toEqual(await urls([]))
  },
)

it('porta ocupada continua sendo erro', async () => {
  const vite = () =>
    createServer({
      root,
      configFile: false,
      logLevel: 'silent',
      server: { port, host: 'localhost', strictPort: true },
      plugins: [viteListenPlugin()],
    })
  const first = await vite()
  const second = await vite()
  try {
    await first.listen()
    await expect(second.listen()).rejects.toThrow('EADDRINUSE')
  } finally {
    await second.close()
    await first.close()
  }
})
