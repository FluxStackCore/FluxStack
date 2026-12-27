import { defineConfig, devices } from '@playwright/test'

// Os POSTs de SSE/HTTP (/api/live/{sse,http}/send, /close) são autenticados pelo
// token secreto em header, não por CSRF. Sem esta exclusão o plugin CSRF (cópia
// npm) devolve 403 e o Live não funciona fora do WebSocket. Ver .env.example.
const CSRF_EXCLUDE_PATHS =
  '/api/health,/api/auth/info,/swagger,/api/live/sse/send,/api/live/http/send,/api/live/http/close'

/**
 * Servidores de E2E. Cada um é o app completo (Elysia + Vite RSC) com um
 * ambiente diferente. Portas próprias (backend + Vite + HMR) para rodarem lado a
 * lado. O Playwright mata a ÁRVORE de cada processo no fim (no Windows via
 * `taskkill /T /F`), então nada fica preso nas portas.
 *
 *   default   :3000  padrão do app (cliente sse→http, servidor SSE+HTTP ligados)
 *   websocket :3101  cliente VITE_LIVE_TRANSPORT=websocket
 *   http      :3102  cliente VITE_LIVE_TRANSPORT=http
 *   sse-off   :3103  servidor LIVE_SSE_ENABLED=false, cliente padrão (sse→http)
 *   rsc       :3104  app padrão com as páginas de tests/fixtures/pages
 */
export const E2E_SERVERS = {
  default: { port: 3000, vitePort: 5173, env: {} },
  websocket: { port: 3101, vitePort: 5201, env: { VITE_LIVE_TRANSPORT: 'websocket' } },
  http: { port: 3102, vitePort: 5202, env: { VITE_LIVE_TRANSPORT: 'http' } },
  'sse-off': { port: 3103, vitePort: 5203, env: { VITE_LIVE_TRANSPORT: 'sse', LIVE_SSE_ENABLED: 'false' } },
  rsc: { port: 3104, vitePort: 5204, env: { FLUXSTACK_PAGES_DIR: 'tests/fixtures/pages' } },
} as const

type ServerName = keyof typeof E2E_SERVERS

const baseURL = (name: ServerName) => `http://localhost:${E2E_SERVERS[name].port}`

function webServer(name: ServerName) {
  const s = E2E_SERVERS[name]
  return {
    // Sem `--watch` (o `bun run dev` usa): um servidor de teste não deve reiniciar.
    command: 'bun app/server/index.ts',
    // Espera o SSR responder (não só a porta abrir): já aquece o ambiente RSC.
    url: `${baseURL(name)}/`,
    reuseExistingServer: false,
    timeout: 180_000,
    stdout: 'ignore' as const,
    stderr: 'pipe' as const,
    env: {
      NODE_ENV: 'development',
      RSC_ENABLED: process.env.RSC_ENABLED ?? 'true',
      // 'localhost' pode escutar só em IPv6, e o fetch do Node tentar IPv4.
      HOST: '127.0.0.1',
      PORT: String(s.port),
      VITE_PORT: String(s.vitePort),
      VITE_CACHE_DIR: `node_modules/.vite-e2e/${name}`,
      FRONTEND_PORT: String(s.vitePort),
      VITE_LIVE_TRANSPORT: 'sse',
      LIVE_SSE_ENABLED: 'true',
      LIVE_HTTP_ENABLED: 'true',
      CSRF_EXCLUDE_PATHS,
      // Logs de debug do Live (DEBUG_LIVE=true no .env) poluem e pesam no teste.
      DEBUG_LIVE: 'false',
      ...s.env,
    },
  }
}

const chrome = devices['Desktop Chrome']

export default defineConfig({
  testDir: './tests/e2e',
  testMatch: '**/*.spec.ts',
  // Aquece o bundle do cliente em cada servidor (ver global-setup.ts).
  globalSetup: './tests/e2e/global-setup.ts',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  // 4 servidores Vite+RSC na mesma máquina: limitar workers evita timeouts de
  // compilação a frio no Windows.
  workers: process.env.CI ? 1 : 4,
  reporter: [['list'], ['html', { open: 'never' }]],
  timeout: 60_000,
  expect: { timeout: 10_000 },

  use: {
    // Entrar pelo Elysia (API + Live + frontend via proxy Vite). A porta do Vite
    // é detalhe interno; pelo Elysia tudo é mesma origem.
    trace: 'retain-on-failure',
  },

  projects: [
    {
      // Specs de página + SSR + transporte SSE (padrão) no servidor padrão.
      name: 'chromium',
      testIgnore: [
        '**/transport/websocket.spec.ts',
        '**/transport/http.spec.ts',
        '**/transport/fallback.spec.ts',
        '**/rsc/**',
      ],
      use: { ...chrome, baseURL: baseURL('default') },
    },
    {
      name: 'transport-websocket',
      testMatch: '**/transport/websocket.spec.ts',
      use: { ...chrome, baseURL: baseURL('websocket') },
    },
    {
      name: 'transport-http',
      testMatch: '**/transport/http.spec.ts',
      use: { ...chrome, baseURL: baseURL('http') },
    },
    {
      name: 'transport-fallback',
      testMatch: '**/transport/fallback.spec.ts',
      use: { ...chrome, baseURL: baseURL('sse-off') },
    },
    {
      name: 'rsc',
      testMatch: '**/rsc/*.spec.ts',
      use: { ...chrome, baseURL: baseURL('rsc') },
    },
  ],

  webServer: [webServer('default'), webServer('websocket'), webServer('http'), webServer('sse-off'), webServer('rsc')],
})
