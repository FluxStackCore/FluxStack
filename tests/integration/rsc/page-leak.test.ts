// O dado de uma pessoa não pode chegar a outra. Servidor de verdade, em produção, com as páginas de
// tests/fixtures/pages/vazamento: 24 pessoas ao mesmo tempo, cada uma com um segredo no cookie, na sessão,
// no `Authorization` ou na busca, numa página com `cache = {...}` que vence a cada segundo.
import { execFileSync, spawn, type ChildProcess } from 'child_process'
import { randomBytes } from 'crypto'
import { mkdtempSync, rmSync } from 'fs'
import { tmpdir } from 'os'
import { join, resolve } from 'path'
import { afterAll, beforeAll, expect, it } from 'vitest'

const ROOT = resolve(__dirname, '../../..')
const SHARED = '/vazamento/compartilhada'
const CONTROL = '/vazamento/controle'
const SECRET = /S\d+x[a-z0-9]{8}/g
const PEOPLE = 24

// O servidor liga numa pasta vazia: o build fica onde ele o procura, e nada do repositório (.env, dist) entra.
const dir = mkdtempSync(join(tmpdir(), 'flux-vazamento-'))
const port = 20_000 + Math.floor(Math.random() * 20_000)
const base = `http://127.0.0.1:${port}`
const key = randomBytes(32)
let server: ChildProcess
let output = ''
let csrf = ''

const env = { ...process.env, NODE_ENV: 'production', RSC_ENABLED: 'true', FLUXSTACK_PAGES_DIR: 'tests/fixtures/pages' }

beforeAll(async () => {
  execFileSync('bun', ['tests/fixtures/build-pages.ts', join(dir, 'app/client/dist')], {
    cwd: ROOT,
    stdio: 'pipe',
    env,
  })
  server = spawn('bun', [join(ROOT, 'app/server/index.ts')], {
    cwd: dir,
    env: {
      ...env,
      PORT: String(port),
      HOST: '127.0.0.1',
      SHOW_SERVER_BANNER: 'false',
      AUTH_DEFAULT_GUARD: 'session',
      APP_SESSION_SECRET: key.toString('hex'),
      LIVE_STATE_SECRET: key.toString('hex'),
      CSRF_SECRET: key.toString('hex'),
      JWT_SECRET: key.toString('hex'),
      RSC_ACTIONS_KEY: key.toString('base64'),
    },
  })
  server.stdout?.on('data', (chunk: Buffer) => (output += chunk))
  server.stderr?.on('data', (chunk: Buffer) => (output += chunk))
  const exited = new Promise<never>((_, reject) =>
    server.once('exit', (code) => reject(new Error(`o servidor saiu com ${code}: ${output}`))),
  )
  const ready = async () => {
    for (;;) {
      const response = await fetch(`${base}/api/__csrf`).catch(() => null)
      if (response?.ok) return ((await response.json()) as { token: string }).token
      await new Promise((r) => setTimeout(r, 200))
    }
  }
  csrf = await Promise.race([ready(), exited])
  exited.catch(() => {})
}, 240_000)

afterAll(async () => {
  server?.removeAllListeners('exit')
  // A pasta é o diretório do processo: só dá para apagar depois que ele sai.
  const gone = new Promise((done) => server?.once('exit', done))
  if (server?.kill()) await gone
  rmSync(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 200 })
})

interface Visit {
  path: string
  kind: string
  secret: string
  status: number
  cacheControl: string
  setCookie: string | null
  /** Segredos que vieram na resposta, no corpo ou nos headers. */
  seen: string[]
  render: string | undefined
}

async function visit(path: string, i: number): Promise<Visit> {
  const secret = `S${i}x${randomBytes(4).toString('hex')}`
  const kind = ['anônimo', 'sessão', 'Authorization'][i % 3]!
  const headers: Record<string, string> = {
    cookie: `XSRF-TOKEN=${csrf}; nome=${secret}${kind === 'sessão' ? `; fluxstack_session=${secret}` : ''}`,
    ...(kind === 'Authorization' ? { authorization: `Bearer ${secret}` } : {}),
  }
  const address = path + (i % 2 ? '.rsc' : '') + (i % 4 === 0 ? `?de=${secret}` : '')
  const response = await fetch(base + address, { headers })
  const text = await response.text()
  return {
    path: address.replace(secret, '…'),
    kind,
    secret,
    status: response.status,
    cacheControl: response.headers.get('cache-control') ?? '',
    setCookie: response.headers.get('set-cookie'),
    seen: (text + JSON.stringify([...response.headers])).match(SECRET) ?? [],
    render: /render-(?:<!-- -->|",)?(\d+)/.exec(text)?.[1],
  }
}

/** Rodadas de 24 pedidos juntos, por `ms`, com pausas que deixam a página vencer no meio. */
async function crowd(path: string, ms: number): Promise<Visit[]> {
  const visits: Visit[] = []
  for (const end = Date.now() + ms; Date.now() < end; ) {
    visits.push(...(await Promise.all(Array.from({ length: PEOPLE }, (_, i) => visit(path, i)))))
    await new Promise((r) => setTimeout(r, 100 + Math.random() * 300))
  }
  return visits
}

/** O que cada pessoa recebeu que era de outra. */
const leaks = (visits: Visit[]) =>
  visits.flatMap(({ path, kind, secret, seen }) =>
    seen.filter((found) => found !== secret).map((found) => `${kind} em ${path} recebeu ${found}`),
  )

it('página com `cache` declarado: ninguém recebe o segredo de outra pessoa, e a cópia sai sem ninguém', async () => {
  const visits = await crowd(SHARED, 5000)
  expect(visits.length).toBeGreaterThan(PEOPLE * 5)
  expect(visits.filter(({ status }) => status !== 200)).toEqual([])
  expect(leaks(visits)).toEqual([])
  // Nem o próprio: o render que vai para o cache não enxerga quem pediu.
  expect(visits.filter(({ seen }) => seen.length > 0)).toEqual([])

  // A página venceu e foi remontada durante a carga, e bem menos vezes do que foi pedida.
  const renders = new Set(visits.map(({ render }) => render))
  expect(renders.has(undefined)).toBe(false)
  expect(renders.size).toBeGreaterThan(2)
  expect(renders.size).toBeLessThan(visits.length / 10)

  // Com sessão, `Authorization` ou busca, a cópia sai `public`; e nunca junto de um cookie.
  for (const kind of ['anônimo', 'sessão', 'Authorization']) {
    const mine = visits.filter((v) => v.kind === kind)
    expect(mine.filter((v) => v.cacheControl.startsWith('public')).length).toBeGreaterThan(mine.length / 2)
  }
  expect(visits.some((v) => v.path.includes('?de=') && v.cacheControl.startsWith('public'))).toBe(true)
  for (const { cacheControl, setCookie } of visits) {
    expect(cacheControl).toMatch(/^public, s-maxage=1, |^private, no-store$/)
    if (setCookie) expect(cacheControl).toBe('private, no-store')
  }
}, 60_000)

it('controle: a página que vaza de propósito é acusada pelo mesmo teste', async () => {
  const visits = await crowd(CONTROL, 1000)
  expect(leaks(visits).length).toBeGreaterThan(0)
  for (const { cacheControl } of visits) expect(cacheControl).toBe('private, no-store')
}, 60_000)

it('com login de verdade: a cópia sai `public`, sem o nome de quem entrou', async () => {
  const name = `Zuleica${randomBytes(4).toString('hex')}`
  const register = await fetch(`${base}/api/auth/register`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-csrf-token': csrf, cookie: `XSRF-TOKEN=${csrf}`, origin: base },
    body: JSON.stringify({ name, email: `${name}@exemplo.com`, password: 'segredo123' }),
  })
  expect(register.status).toBe(201)
  const session = register.headers
    .getSetCookie()
    .map((cookie) => cookie.split(';')[0])
    .join('; ')
  expect(session).toContain('fluxstack_session=')
  const cookie = `XSRF-TOKEN=${csrf}; ${session}`
  const me = (await (await fetch(`${base}/api/auth/me`, { headers: { cookie } })).json()) as { user?: { name: string } }
  expect(JSON.stringify(me)).toContain(name)

  for (const path of [SHARED, `${SHARED}?q=1`, `${SHARED}.rsc`]) {
    const response = await fetch(base + path, { headers: { cookie } })
    expect(response.headers.get('cache-control')).toMatch(/^public/)
    expect(response.headers.get('set-cookie')).toBeNull()
    expect(await response.text()).not.toContain(name)
  }
}, 60_000)
