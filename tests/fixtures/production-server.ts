// O app de verdade, em produção, com as páginas de tests/fixtures/pages: build do Vite e `app/server/index.ts`.
// É o único jeito de testar o cache de página, que em desenvolvimento fica desligado.
import { execFileSync, spawn } from 'child_process'
import { randomBytes } from 'crypto'
import { mkdtempSync, rmSync } from 'fs'
import { tmpdir } from 'os'
import { join, resolve } from 'path'
import { writeLiveFiles } from '@core/build/live-files'

const ROOT = resolve(__dirname, '../..')

export interface ProductionServer {
  base: string
  /** Token CSRF válido: vai no cookie `XSRF-TOKEN` e no header `x-csrf-token`. */
  csrf: string
  stop(): Promise<void>
}

export async function startProductionServer(extra: Record<string, string> = {}): Promise<ProductionServer> {
  // O servidor liga numa pasta vazia: o build fica onde ele o procura, e nada do repositório (.env, dist) entra.
  const dir = mkdtempSync(join(tmpdir(), 'flux-producao-'))
  const port = 20_000 + Math.floor(Math.random() * 20_000)
  const base = `http://127.0.0.1:${port}`
  const key = randomBytes(32)
  const env = {
    ...process.env,
    NODE_ENV: 'production',
    RSC_ENABLED: 'true',
    FLUXSTACK_PAGES_DIR: 'tests/fixtures/pages',
  }

  // Em produção o servidor não gera as listas de Live Components e de salas: sem isto, o teste só passaria depois
  // de outro que ligasse o servidor de desenvolvimento.
  writeLiveFiles(ROOT)
  execFileSync('bun', ['tests/fixtures/build-pages.ts', join(dir, 'app/client/dist')], {
    cwd: ROOT,
    stdio: 'pipe',
    env,
  })
  const server = spawn('bun', [join(ROOT, 'app/server/index.ts')], {
    cwd: dir,
    env: {
      ...env,
      // O build fica fora do projeto: sem isto o Bun buscaria `elysia` e os outros pacotes no cache global dele,
      // outra cópia, que muda quando qualquer `bun install` roda na máquina.
      NODE_PATH: join(ROOT, 'node_modules'),
      PORT: String(port),
      HOST: '127.0.0.1',
      SHOW_SERVER_BANNER: 'false',
      AUTH_DEFAULT_GUARD: 'session',
      LIVE_STATE_SECRET: key.toString('hex'),
      CSRF_SECRET: key.toString('hex'),
      RSC_ACTIONS_KEY: key.toString('base64'),
      ...extra,
    },
  })
  let output = ''
  server.stdout.on('data', (chunk: Buffer) => (output += chunk))
  server.stderr.on('data', (chunk: Buffer) => (output += chunk))
  const gone = new Promise<number | null>((done) => server.once('exit', done))
  const stop = async () => {
    // A pasta é o diretório do processo: só dá para apagar depois que ele sai.
    if (server.exitCode === null && server.kill()) await gone
    rmSync(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 200 })
  }

  const ready = async () => {
    while (server.exitCode === null) {
      const response = await fetch(`${base}/api/__csrf`).catch(() => null)
      if (response?.ok) return ((await response.json()) as { token: string }).token
      await new Promise((r) => setTimeout(r, 200))
    }
    throw new Error(`o servidor saiu com ${server.exitCode}: ${output}`)
  }
  try {
    return { base, csrf: await ready(), stop }
  } catch (error) {
    await stop()
    throw error
  }
}
