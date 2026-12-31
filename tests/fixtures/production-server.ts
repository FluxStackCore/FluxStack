// O app de verdade, em produção, com as páginas de tests/fixtures/pages: build do Vite e `app/server/index.ts`.
// É o único jeito de testar o cache de página, que em desenvolvimento fica desligado.
import { execFileSync, spawn } from 'child_process'
import { randomBytes } from 'crypto'
import { mkdtempSync, rmSync } from 'fs'
import { join, resolve } from 'path'
import { writeLiveFiles } from '@core/build/live-files'

const ROOT = resolve(__dirname, '../..')

export interface ProductionServer {
  base: string
  /** A pasta em que ele roda. */
  dir: string
  /** Token CSRF válido: vai no cookie `XSRF-TOKEN` e no header `x-csrf-token`. */
  csrf: string
  /** O que o servidor escreveu até agora. */
  output(): string
  stop(): Promise<void>
}

interface Fixture {
  /** Quem liga o servidor. */
  entry?: string
  pages?: string
  /** O modo SPA, com o `App.tsx` do modelo. */
  spa?: boolean
}

export async function startProductionServer(
  extra: Record<string, string> = {},
  { entry = 'app/server/index.ts', pages = 'tests/fixtures/pages', spa = false }: Fixture = {},
): Promise<ProductionServer> {
  // O servidor liga numa pasta vazia: o build fica onde ele o procura, e nada do repositório (.env, dist) entra.
  // Em node_modules, para o build achar os pacotes: fora do repositório, o Bun os baixaria.
  const dir = mkdtempSync(join(ROOT, 'node_modules', '.producao-'))
  const port = 20_000 + Math.floor(Math.random() * 20_000)
  const base = `http://127.0.0.1:${port}`
  const key = randomBytes(32)
  const env = {
    ...process.env,
    NODE_ENV: 'production',
    RSC_ENABLED: String(!spa),
    FLUXSTACK_PAGES_DIR: pages,
  }

  // Em produção o servidor não gera as listas de Live Components e de salas: sem isto, o teste só passaria depois
  // de outro que ligasse o servidor de desenvolvimento.
  writeLiveFiles(ROOT)
  execFileSync('bun', ['tests/fixtures/build-pages.ts', join(dir, spa ? 'dist' : 'app/client/dist')], {
    cwd: ROOT,
    stdio: 'pipe',
    env,
  })
  const server = spawn('bun', [join(ROOT, entry)], {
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
    return { base, dir, csrf: await ready(), output: () => output, stop }
  } catch (error) {
    await stop()
    throw error
  }
}
