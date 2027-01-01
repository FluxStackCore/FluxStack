#!/usr/bin/env bun
// Ensaio do projeto criado: empacota este repositório como o npm faria, cria um projeto a partir do pacote e o usa
// como um dev e um visitante usariam. Pega o que funciona aqui e não funciona no projeto. Roda igual no CI.
//
//   bun run check:project                              # páginas no servidor, contas na memória
//   bun run check:project --db sqlite --docker         # e também a imagem que o build gera
//   bun run check:project --db postgres                # liga o Postgres do docker-compose.dev.yml do projeto
//   bun run check:project --db postgres --database-url postgres://u:s@host:5432/banco   # sem Docker: um Postgres seu
//   bun run check:project --empty                      # sem os exemplos
//   bun run check:project --mode spa --port 4610
//   bun run check:project --package                    # com o framework em node_modules/fluxstack, e sem a pasta core/
//   bun run check:project --packages ../pacotes        # .tgz de pacotes @fluxstack/* que ainda não estão no npm
//   bun run check:project --keep                       # não apaga o projeto no fim (diz onde ele ficou)

import { spawn } from 'child_process'
import {
  appendFileSync,
  copyFileSync,
  cpSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'fs'
import { createServer } from 'net'
import { tmpdir } from 'os'
import { basename, dirname, join, resolve } from 'path'
import { parseArgs } from 'util'
import type { Browser } from '@playwright/test'

const ROOT = join(import.meta.dir, '..')
const { values: options } = parseArgs({
  options: {
    mode: { type: 'string', default: 'ssr' },
    db: { type: 'string' },
    'database-url': { type: 'string' },
    empty: { type: 'boolean', default: false },
    docker: { type: 'boolean', default: false },
    port: { type: 'string', default: '3000' },
    package: { type: 'boolean', default: false },
    packages: { type: 'string' },
    keep: { type: 'boolean', default: false },
  },
})
const port = Number(options.port)
const site = `http://localhost:${port}`

const composeName = process.env.COMPOSE_PROJECT_NAME ?? 'fluxstack-ensaio'
// No Windows do CI a pasta temporária vem com o nome curto (`RUNNER~1`), que nenhum projeto de verdade tem.
const work = mkdtempSync(join(realpathSync.native(tmpdir()), 'fluxstack-ensaio-'))
const project = join(work, 'projeto')
const startedAt = Date.now()
/** Onde o projeto tem o framework. */
const FRAMEWORK = options.package ? 'node_modules/fluxstack' : 'core'

// ─── Processos ───────────────────────────────────────────────────────────────

/** Roda até o fim. Só mostra a saída se falhar. */
async function run(cwd: string, cmd: string[], env: Record<string, string> = {}): Promise<string> {
  const child = Bun.spawn(cmd, {
    cwd,
    env: { ...process.env, ...env },
    stdin: 'ignore',
    stdout: 'pipe',
    stderr: 'pipe',
  })
  const [stdout, stderr, code] = await Promise.all([
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
    child.exited,
  ])
  if (code !== 0)
    throw new Error(
      `${cmd.join(' ')} saiu com código ${code}\n${(stdout + stderr).replace(/\n\s*\n/g, '\n').slice(-6000)}`,
    )
  return stdout
}

/** Liga um comando do projeto, usa enquanto ele roda e o desliga, com os processos que ele abriu. */
async function whileRunning(
  cmd: string[],
  env: Record<string, string>,
  use: () => Promise<void>,
  cwd = project,
): Promise<void> {
  const windows = process.platform === 'win32'
  await portMustBeFree()
  const child = spawn(cmd[0] ?? '', cmd.slice(1), {
    cwd,
    env: { ...process.env, PORT: String(port), ...env },
    stdio: ['ignore', 'pipe', 'pipe'],
    detached: !windows,
  })
  let output = ''
  for (const stream of [child.stdout, child.stderr]) stream.on('data', (text: Buffer) => (output += text))
  const exited = new Promise<void>((done) => child.once('close', () => done()))
  const died = exited.then(() => Promise.reject(new Error('o processo terminou antes da hora')))
  died.catch(() => {})
  try {
    await Promise.race([healthy(), died])
    await Promise.race([use(), died])
  } catch (error) {
    throw new Error(`${cmd.join(' ')}: ${reason(error)}\n--- saída do servidor ---\n${output.slice(-6000)}`)
  } finally {
    if (child.pid && child.exitCode === null) {
      if (windows) await run(work, ['taskkill', '/T', '/F', '/PID', String(child.pid)]).catch(() => {})
      else process.kill(-child.pid, 'SIGTERM')
    }
    await exited
  }
}

/** Outro servidor nesta porta responderia por ele, e o ensaio passaria sem testar nada. */
async function portMustBeFree(): Promise<void> {
  await new Promise<void>((done, fail) => {
    const probe = createServer()
    probe.once('error', () => fail(new Error(`A porta ${port} está ocupada: use --port`)))
    probe.listen(port, () => probe.close(() => done()))
  })
}

async function healthy(): Promise<void> {
  const deadline = Date.now() + 90_000
  while (Date.now() < deadline) {
    const response = await fetch(`${site}/api/health`).catch(() => null)
    if (response?.ok) return
    await Bun.sleep(300)
  }
  throw new Error('/api/health não respondeu em 90 s')
}

// ─── O que o visitante faz ───────────────────────────────────────────────────

const reason = (error: unknown) => (error instanceof Error ? error.message : String(error))

function expect(condition: unknown, what: string): asserts condition {
  if (!condition) throw new Error(what)
}

async function get(path: string, headers: Record<string, string> = {}): Promise<string> {
  const response = await fetch(site + path, { headers })
  expect(response.ok, `GET ${path} respondeu ${response.status}`)
  return response.text()
}

/** A página e o JavaScript e o CSS que ela pede. */
async function page(path: string): Promise<void> {
  const html = await get(path, { accept: 'text/html' })
  if (options.mode === 'ssr') expect(/<h1[\s>]/.test(html), `${path} veio sem o conteúdo no HTML`)
  const assets = [...html.matchAll(/(?:src|href)="(\/[^"]+\.(?:js|css)[^"]*)"/g)].map(([, asset = '']) => asset)
  expect(assets.length > 0, `${path} não pede nenhum JavaScript nem CSS`)
  for (const asset of new Set(assets)) await get(asset.replaceAll('&amp;', '&'))
}

/** Uma conta por visita: com um Postgres de fora, a da etapa anterior continua no banco. */
const account = { email: '', password: 'senha-do-ensaio' }

/** Entra pela API como o site faz, com o token CSRF, e devolve o cookie de quem entrou. */
async function enter(route: 'login' | 'register'): Promise<string> {
  const csrf = await fetch(`${site}/api/__csrf`)
  const { token } = (await csrf.json()) as { token: string }
  const cookies = (response: Response) => response.headers.getSetCookie().map((cookie) => cookie.split(';')[0] ?? '')
  const response = await fetch(`${site}/api/auth/${route}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-csrf-token': token, cookie: cookies(csrf).join('; ') },
    body: JSON.stringify(route === 'register' ? { name: 'Ensaio', ...account } : account),
  })
  expect(response.ok, `POST /api/auth/${route} respondeu ${response.status}: ${await response.clone().text()}`)
  const session = cookies(response).join('; ')
  const me = JSON.parse(await get('/api/auth/me', { cookie: session })) as { user: { email?: string } }
  expect(me.user.email === account.email, `/api/auth/me não reconheceu a conta depois do ${route}`)
  return session
}

/** Um Live Component por SSE, com o login do site; e um arquivo enviado por ele. Devolve o endereço do arquivo. */
async function live(session: string): Promise<string> {
  // A versão instalada no projeto, e não a deste repositório.
  const entry = Bun.resolveSync('@fluxstack/live-client', project)
  const { ChunkedUploader, LiveComponentHandle, LiveConnection } = (await import(
    entry
  )) as typeof import('@fluxstack/live-client')
  const { ticket } = JSON.parse(await get('/api/auth/live-ticket', { cookie: session })) as { ticket: string | null }
  expect(ticket, 'não veio o bilhete do Live para quem entrou')

  const connection = new LiveConnection({
    url: `${site.replace('http', 'ws')}/api/live/ws`,
    transport: 'sse',
    auth: { ticket },
  })
  try {
    const name = options.empty ? 'LiveEnsaio' : 'LiveSharedCounter'
    const counter = new LiveComponentHandle<{ count: number }>(connection, name, { autoMount: false })
    await until(() => connection.state.connected, 'a conexão Live por SSE não abriu')
    expect(connection.state.transport === 'sse', `o Live conectou por ${connection.state.transport}, e não por SSE`)
    await until(() => connection.state.authenticated, 'o login do site não chegou ao Live')
    await counter.mount()
    const before = counter.state.count
    await counter.call('increment')
    await until(() => counter.state.count === before + 1, 'o contador não mudou depois da action')

    const receiver = new LiveComponentHandle(connection, 'LiveEnsaio', { autoMount: false })
    await receiver.mount()
    const url = await new Promise<string>((done, fail) => {
      void new ChunkedUploader(receiver.componentId ?? '', {
        sendMessageAndWait: (message, timeout) => connection.sendMessageAndWait(message, timeout),
        sendBinaryAndWait: (data, requestId, timeout) => connection.sendBinaryAndWait(data, requestId, timeout),
        onComplete: ({ fileUrl }) => (fileUrl ? done(fileUrl) : fail(new Error('o envio não devolveu o endereço'))),
        onError: (error) => fail(new Error(`envio de arquivo: ${error}`)),
      }).uploadFile(new File([FILE_TEXT], 'ensaio.pdf', { type: 'application/pdf' }))
    })
    return url
  } finally {
    connection.destroy()
  }
}

async function until(done: () => boolean, problem: string): Promise<void> {
  const deadline = Date.now() + 15_000
  while (!done()) {
    if (Date.now() > deadline) throw new Error(problem)
    await Bun.sleep(50)
  }
}

/** O Chromium do Playwright ou, sem ele, o Chrome ou o Edge da máquina: as do CI já trazem um. */
async function openBrowser(): Promise<Browser> {
  const { chromium } = await import('@playwright/test')
  const problems: string[] = []
  for (const channel of [undefined, 'chrome', 'msedge']) {
    try {
      return await chromium.launch(channel ? { channel } : {})
    } catch (error) {
      problems.push(reason(error).split('\n')[0] ?? '')
    }
  }
  throw new Error(`nenhum navegador abriu (bunx playwright install chromium):\n${problems.join('\n')}`)
}

/** A página num navegador: sem erro no console, com o CSS, e com o Live Component respondendo ao clique. */
async function inBrowser(dev = false): Promise<void> {
  const browser = await openBrowser()
  try {
    const tab = await browser.newPage()
    const errors: string[] = []
    tab.on('pageerror', (error) => errors.push(error.message))
    tab.on('console', (message) => {
      if (message.type() === 'error') errors.push(`${message.text()} ${message.location().url}`)
    })
    const loaded: string[] = []
    tab.on('request', (request) => loaded.push(request.url()))
    await tab.goto(`${site}${PAGES.at(-1)}`, { timeout: 60_000 })
    await tab.locator('h1').first().waitFor()
    if (!options.empty) {
      const more = tab.getByRole('button', { name: 'Aumentar' })
      const number = tab.locator('span.tabular-nums')
      await tab.locator('button[aria-label="Aumentar"]:enabled').waitFor({ timeout: 30_000 })
      const color = await more.evaluate((button) => getComputedStyle(button).backgroundColor)
      expect(color !== 'rgba(0, 0, 0, 0)', 'o botão do contador veio sem o CSS')
      const before = Number(await number.innerText())
      await more.click()
      await tab.getByText(String(before + 1), { exact: true }).waitFor({ timeout: 15_000 })
    }
    if (dev) oneCopyInBrowser(loaded)
    expect(errors.length === 0, `erros no navegador:\n${errors.join('\n')}`)
  } finally {
    await browser.close()
  }
}

/**
 * No dev, com o framework em node_modules, o Vite pode dar dois endereços ao mesmo arquivo: seriam dois contextos do
 * React, e `usePathname()` ficaria vazio sem nenhum erro.
 */
function oneCopyInBrowser(urls: string[]): void {
  const own = [...new Set(urls)].filter((url) => url.includes('/fluxstack/client/') && !url.includes('/@id/'))
  const files = own.map((url) => new URL(url).pathname)
  const twice = files.filter((file, i) => files.indexOf(file) !== i)
  expect(twice.length === 0, `o navegador carregou duas vezes: ${twice.join(', ')}`)
  if (options.mode === 'ssr')
    expect(
      files.some((file) => file.endsWith('/entry.browser.tsx')),
      'a entrada não veio do pacote',
    )
}

// O servidor confere se o começo do arquivo é mesmo do tipo declarado.
const FILE_TEXT = '%PDF-1.4 arquivo do ensaio'
const file = async (url: string) => expect((await get(url)) === FILE_TEXT, `${url} não é mais o arquivo enviado`)

const PAGES = options.empty ? ['/'] : ['/', '/shared-counter']

/** O banco está entre o que o servidor confere antes de receber visitas. */
async function databaseIsChecked(): Promise<void> {
  if (!options.db) return
  const { checks } = JSON.parse(await get('/api/ready')) as { checks: Record<string, string> }
  expect(checks.banco === 'ok', `/api/ready não conferiu o banco: ${JSON.stringify(checks)}`)
}

async function visit(): Promise<string> {
  account.email = `ensaio-${Date.now()}@exemplo.com`
  await databaseIsChecked()
  for (const path of PAGES) await page(path)
  const url = await live(await enter('register'))
  await file(url)
  return url
}

/** Depois de desligar e ligar: a conta (se há banco) e o arquivo continuam lá. */
async function comeBack(url: string): Promise<void> {
  await file(url)
  if (options.db) await enter('login')
}

// ─── As etapas ───────────────────────────────────────────────────────────────

async function step(name: string, action: () => Promise<unknown>): Promise<void> {
  const from = Date.now()
  try {
    await action()
  } catch (error) {
    console.error(`✗ ${name}\n${reason(error)}`)
    throw new Error(name)
  }
  console.log(`✓ ${name} (${((Date.now() - from) / 1000).toFixed(1)} s)`)
}

/** `fluxstack-live-client-0.13.0.tgz` → `@fluxstack/live-client`. */
function localPackages(): Record<string, string> {
  if (!options.packages) return {}
  const dir = resolve(options.packages)
  const found: Record<string, string> = {}
  for (const name of readdirSync(dir)) {
    const [, pkg] = /^fluxstack-(.+?)-\d+\.\d+\.\d+.*\.tgz$/.exec(name) ?? []
    if (pkg) found[`@fluxstack/${pkg}`] = `file:${join(dir, name).replaceAll('\\', '/')}`
  }
  expect(Object.keys(found).length > 0, `nenhum pacote @fluxstack/* em ${dir}`)
  return found
}

interface Manifest {
  dependencies?: Record<string, string>
  devDependencies?: Record<string, string>
  peerDependencies?: Record<string, string>
  overrides?: Record<string, string>
}

function pointToLocalPackages(manifest: string): void {
  const local = localPackages()
  const pkg = JSON.parse(readFileSync(manifest, 'utf-8')) as Manifest
  for (const name of Object.keys(pkg.dependencies ?? {})) {
    const path = local[name]
    if (path && pkg.dependencies) pkg.dependencies[name] = path
  }
  if (Object.keys(local).length > 0) pkg.overrides = { ...pkg.overrides, ...local }
  writeFileSync(manifest, `${JSON.stringify(pkg, null, 2)}\n`)
}

async function create(): Promise<void> {
  await run(ROOT, ['bun', 'pm', 'pack', '--destination', work])
  const packed = readdirSync(work).find((name) => name.endsWith('.tgz'))
  expect(packed, 'bun pm pack não gerou o pacote')
  // O que o `bunx create-fluxstack` faz: instala o pacote numa pasta à parte e roda o comando dele.
  const bin = join(work, 'bin')
  mkdirSync(bin)
  writeFileSync(
    join(bin, 'package.json'),
    JSON.stringify({ dependencies: { 'create-fluxstack': `file:../${packed}` } }),
  )
  pointToLocalPackages(join(bin, 'package.json'))
  await run(bin, ['bun', 'install'])
  const command = join(bin, 'node_modules', 'create-fluxstack', 'create-fluxstack.ts')
  const flags = ['--mode', options.mode, '--no-install', '--no-git']
  if (options.db) flags.push('--db', options.db)
  if (options.empty) flags.push('--empty')
  await run(work, ['bun', command, 'projeto', ...flags])
  besideLiveMonorepo()
}

/** Troca em um arquivo do projeto, e para se não houver o que trocar: o ensaio passaria sem testar nada. */
function replaceIn(file: string, from: string, to: string): void {
  const path = join(project, file)
  const text = readFileSync(path, 'utf-8')
  expect(text.includes(from), `${file} do projeto não tem mais ${from}`)
  writeFileSync(path, text.replaceAll(from, to))
}

/**
 * O framework como pacote (#116): sai a pasta `core/`, entra o .tgz dela em node_modules. O gerador ainda não faz isso;
 * estas trocas são as que ele e o `upgrade` farão. Nenhum arquivo de `app/` muda.
 */
async function usePackage(): Promise<void> {
  await run(join(ROOT, 'core'), ['bun', 'pm', 'pack', '--destination', project])
  const packed = readdirSync(project).find((name) => /^fluxstack-.*\.tgz$/.test(name))
  expect(packed, 'bun pm pack não gerou o pacote de core/')
  const copied = join(work, 'core-copiado')
  renameSync(join(project, 'core'), copied)
  dropFrameworkDependencies(copied)
  rmSync(copied, { recursive: true })

  replaceIn('package.json', 'bun run core/cli/index.ts', 'flux')
  replaceIn('package.json', '"dependencies": {', `"dependencies": {\n    "fluxstack": "file:./${packed}",`)
  replaceIn('tsconfig.json', '"./core/', '"./node_modules/fluxstack/')
  // `@/core/client`, que o modelo usa, cairia em `@/*`.
  replaceIn('tsconfig.json', '"@/*": ["./*"]', '"@/core/*": ["./node_modules/fluxstack/*"],\n      "@/*": ["./*"]')
  // Pelo nome do pacote, e não por `@core`: quem carrega o vite.config.ts é o Vite, que ignora o tsconfig.json.
  replaceIn('vite.config.ts', "'./core/", "'fluxstack/")
  for (const name of readdirSync(join(project, 'config', 'system'))) {
    if (name !== 'swagger.config.ts') replaceIn(`config/system/${name}`, "'../../core/", "'fluxstack/")
  }
}

/**
 * As bibliotecas que só o framework usa chegam com o pacote: saem do package.json do projeto, que esconderia uma
 * faltando em core/package.json. Por isso a lista vem do código do core, e não do que ele declara. Uma que também chega
 * por outra biblioteca (`chalk`, pelo `ora`) o ensaio não vê faltar: quem confere é framework-package.test.ts.
 */
function dropFrameworkDependencies(framework: string): void {
  const cites = (dir: string, pattern: (name: string) => string) => {
    const code = [...new Bun.Glob('**/*.{ts,tsx,js,mjs}').scanSync({ cwd: dir, dot: true })]
      .map((file) => readFileSync(join(dir, file), 'utf-8'))
      .join('\n')
    return (name: string) => new RegExp(pattern(name)).test(code)
  }
  const inFramework = cites(
    framework,
    (name) => `(from|import|import\\(|require\\(|resolve(Sync)?\\() ?['"]${name}['"/]`,
  )
  const inProject = cites(project, (name) => `['"]${name}['"/]`)
  const { peerDependencies = {} } = JSON.parse(readFileSync(join(ROOT, 'core', 'package.json'), 'utf-8')) as Manifest
  const manifest = join(project, 'package.json')
  const pkg = JSON.parse(readFileSync(manifest, 'utf-8')) as Manifest
  const dropped = Object.keys({ ...pkg.dependencies, ...pkg.devDependencies }).filter(
    (name) => !(name in peerDependencies) && inFramework(name) && !inProject(name),
  )
  expect(dropped.length > 0, 'nenhuma biblioteca do framework saiu do package.json do projeto')
  for (const name of dropped) {
    delete pkg.dependencies?.[name]
    delete pkg.devDependencies?.[name]
  }
  writeFileSync(manifest, `${JSON.stringify(pkg, null, 2)}\n`)
}

/** Duas cópias de uma destas quebram calado: hooks do React, tipos do Elysia, salas do Live. */
function oneCopyOfEach(): void {
  for (const name of ['elysia', 'react', 'react-dom', 'vite', '@sinclair/typebox', '@fluxstack/live', 'fluxstack']) {
    const copies = [...new Bun.Glob(`**/node_modules/${name}/package.json`).scanSync({ cwd: project, dot: true })]
    expect(copies.length === 1, `${copies.length} cópias de ${name}: ${copies.join(', ')}`)
  }
}

/** Só o que o build gerou, noutra pasta e sem o projeto por perto, com as dependências que a imagem instala. */
async function productionAlone(): Promise<void> {
  const alone = join(work, 'producao')
  cpSync(join(project, 'dist'), alone, { recursive: true })
  const { dependencies = {} } = JSON.parse(readFileSync(join(alone, 'package.json'), 'utf-8')) as Manifest
  expect(!('fluxstack' in dependencies), 'o servidor pronto pede o pacote fluxstack, que já devia estar dentro dele')
  await run(alone, ['bun', 'install', '--production'])
  renameSync(project, `${project}-fora`)
  try {
    // `--no-install`: sem ele, o Bun baixaria calado um pacote que faltasse.
    await whileRunning(
      ['bun', '--no-install', 'index.js'],
      { NODE_ENV: 'production' },
      async () => {
        await visit()
        await inBrowser()
      },
      alone,
    )
  } finally {
    renameSync(`${project}-fora`, project)
  }
}

/** Uma pasta vizinha com o nome do monorepo não é do projeto (#170): se ele ler o código dela, quebra. */
function besideLiveMonorepo(): void {
  for (const name of ['core', 'client', 'react']) {
    const source = join(work, 'fluxstack-live', 'packages', name, 'src')
    mkdirSync(source, { recursive: true })
    writeFileSync(join(source, 'index.ts'), "throw new Error('código de ../fluxstack-live, que não é do projeto')\n")
  }
}

const postgres = options.db === 'postgres'
let ownDatabase = false
const devCompose = (...args: string[]) =>
  run(project, ['docker', 'compose', '-p', `${composeName}-banco`, '-f', 'docker-compose.dev.yml', ...args], {
    POSTGRES_PORT: String(port + 2),
  })

/**
 * O Postgres do projeto: o de `--database-url`, ou o do `docker-compose.dev.yml` que o projeto traz, como o dev faria com
 * `bun run db:up`. Os comandos do projeto o recebem por DATABASE_URL, que vale mais que o `.env`.
 */
async function startDatabase(): Promise<void> {
  const given = options['database-url']
  if (given) {
    process.env.DATABASE_URL = given
    return
  }
  const env = readFileSync(join(project, '.env'), 'utf-8')
  const [, url] = /^DATABASE_URL=(.+)$/m.exec(env) ?? []
  expect(url, 'o .env do projeto veio sem DATABASE_URL')
  ownDatabase = true
  await devCompose('up', '-d', '--wait')
  process.env.DATABASE_URL = url.replace(':5432/', `:${port + 2}/`)
}

async function stopDatabase(): Promise<void> {
  if (ownDatabase) {
    await devCompose('down', '--volumes', '--remove-orphans').catch((error) => console.error(reason(error)))
  }
}

/**
 * O que quem publica escreve no `.env` ao lado do compose: a senha do Postgres que sobe junto ou, com `--database-url`,
 * o endereço de um banco gerenciado, que faz o do compose não subir.
 */
function databaseForImage(dist: string): void {
  if (!postgres) return
  const given = options['database-url']
  const lines = given
    ? [`MANAGED_DATABASE_URL=${urlFromContainer(given)}`, 'POSTGRES_REPLICAS=0']
    : ['POSTGRES_PASSWORD=senhadoensaio']
  appendFileSync(join(dist, '.env'), `\n${lines.join('\n')}\n`)
}

/** Um banco nesta máquina, visto de dentro do contêiner. */
function urlFromContainer(address: string): string {
  const url = new URL(address)
  if (['localhost', '127.0.0.1'].includes(url.hostname)) url.hostname = 'host.docker.internal'
  return url.href
}

/** A imagem da raiz roda com `docker run`: alcança o Postgres de desenvolvimento pela rede dele, ou o de `--database-url`. */
function databaseForRootImage(): string[] {
  if (!postgres) return []
  const given = options['database-url']
  if (!given) {
    const url = 'postgres://fluxstack:fluxstack@postgres:5432/app'
    return ['--network', `${composeName}-banco_default`, '-e', `DATABASE_URL=${url}`]
  }
  return ['--add-host', 'host.docker.internal:host-gateway', '-e', `DATABASE_URL=${urlFromContainer(given)}`]
}

/** Nenhum exemplo do modelo aceita arquivos: o ensaio acrescenta um componente, como um dev faria. */
function addUploadComponent(): void {
  const path = join(project, 'app', 'server', 'live', 'LiveEnsaio.ts')
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(
    path,
    `import { LiveComponent } from '@core/types/types'

export class LiveEnsaio extends LiveComponent<typeof LiveEnsaio.defaultState> {
  static componentName = 'LiveEnsaio'
  static publicActions = ['increment'] as const
  static updatableFields = [] as const
  static upload = true
  static defaultState = { count: 0 }

  increment() {
    this.state.count++
  }
}
`,
  )
}

/** Cada arquivo do framework no projeto, com a hora da última gravação e o tamanho. */
function frameworkFiles(): Map<string, string> {
  const core = join(project, FRAMEWORK)
  const files = new Map<string, string>()
  for (const name of readdirSync(core, { recursive: true, encoding: 'utf8' })) {
    const stat = statSync(join(core, name))
    if (stat.isFile()) files.set(name.replaceAll('\\', '/'), `${stat.mtimeMs} ${stat.size}`)
  }
  return files
}

/** O framework vai virar um pacote em node_modules: usar o projeto não pode gravar na pasta dele (#116). */
function frameworkIsUntouched(before: Map<string, string>): void {
  const after = frameworkFiles()
  const written = [...new Set([...before.keys(), ...after.keys()])].filter(
    (name) => before.get(name) !== after.get(name),
  )
  expect(written.length === 0, `gravados em ${FRAMEWORK}/ do projeto: ${written.join(', ')}`)
}

async function docker(): Promise<void> {
  const dist = join(project, 'dist')
  // Só a porta muda; o resto é o compose que o build gerou.
  writeFileSync(
    join(work, 'porta.yml'),
    `services:
  fluxstack:
    ports: !override
      - "${port}:3000"
    extra_hosts:
      - "host.docker.internal:host-gateway"
`,
  )
  databaseForImage(dist)
  const compose = (...args: string[]) =>
    run(dist, [
      'docker',
      'compose',
      '-p',
      composeName,
      '-f',
      'docker-compose.yml',
      '-f',
      join(work, 'porta.yml'),
      ...args,
    ])
  const logs = async (error: unknown) => {
    const text = await compose('logs', '--tail', '80').catch(reason)
    throw new Error(`${reason(error)}\n--- docker compose logs ---\n${text}`)
  }
  let url = ''
  try {
    await portMustBeFree()
    await step('Docker: monta a imagem e liga (healthcheck do compose)', () =>
      compose('up', '-d', '--build', '--wait').catch(logs),
    )
    await step('Docker: página, API, login, Live por SSE e envio de arquivo', async () => {
      url = await visit().catch(logs)
      if (!postgres) return
      const running = (await compose('ps', '--services', '--status', 'running')).split(/\s+/)
      const own = !options['database-url']
      expect(running.includes('postgres') === own, `o Postgres do compose ${own ? 'não subiu' : 'subiu à toa'}`)
    })
    await step('Docker: conta e arquivo continuam lá depois de recriar o contêiner', async () => {
      await compose('up', '-d', '--force-recreate', '--wait').catch(logs)
      await comeBack(url).catch(logs)
    })
  } finally {
    await compose('down', '--volumes', '--rmi', 'local', '--remove-orphans').catch((error) =>
      console.error(reason(error)),
    )
  }
}

/** A imagem do Dockerfile da raiz, montada do código do projeto, como uma plataforma que publica a partir do Git. */
async function rootImage(): Promise<void> {
  if (options.packages || options.package) {
    const manifest = join(project, 'package.json')
    const pkg = JSON.parse(readFileSync(manifest, 'utf-8')) as Manifest
    const inImage: Record<string, string> = {}
    for (const [name, path] of Object.entries(localPackages())) {
      copyFileSync(path.replace('file:', ''), join(project, basename(path)))
      inImage[name] = `file:./${basename(path)}`
      if (pkg.dependencies?.[name]) pkg.dependencies[name] = inImage[name]
    }
    if (options.packages) {
      writeFileSync(manifest, JSON.stringify({ ...pkg, overrides: inImage }))
      rmSync(join(project, 'bun.lock'), { force: true })
    }
    const dockerfile = join(project, 'Dockerfile')
    const original = readFileSync(dockerfile, 'utf-8')
    // O resto do caminho é o de qualquer projeto: o build leva os pacotes locais em dist/vendor.
    const changed = original.replace('COPY package.json ', 'COPY *.tgz package.json ')
    expect(changed !== original, 'o Dockerfile da raiz mudou: não achei onde ele copia o package.json')
    writeFileSync(dockerfile, changed)
  }
  const name = `${process.env.COMPOSE_PROJECT_NAME ?? 'fluxstack-ensaio'}-raiz`
  const volumes = [`${name}-dados`, `${name}-envios`]
  const start = async () => {
    const mounts = ['-v', `${volumes[0]}:/app/data`, '-v', `${volumes[1]}:/app/uploads`]
    await run(project, [
      'docker',
      'run',
      '-d',
      '--name',
      name,
      '-p',
      `${port}:3000`,
      '--health-interval=2s',
      ...mounts,
      ...databaseForRootImage(),
      name,
    ])
    for (let i = 0; i < 60; i++) {
      const state = await run(project, ['docker', 'inspect', '-f', '{{.State.Status}} {{.State.Health.Status}}', name])
      if (state.includes('running healthy')) return
      if (!state.includes('running')) break
      await Bun.sleep(1000)
    }
    throw new Error(`o contêiner não ficou pronto\n${await run(project, ['sh', '-c', `docker logs ${name} 2>&1`])}`)
  }
  let url = ''
  try {
    await portMustBeFree()
    await step('Docker da raiz: monta do código e liga', async () => {
      const spa = options.mode === 'spa' ? ['--build-arg', 'RSC_ENABLED=false'] : []
      await run(project, ['docker', 'build', '-t', name, ...spa, '.'])
      await start()
    })
    await step('Docker da raiz: página, API, login, Live por SSE e envio de arquivo', async () => {
      url = await visit()
    })
    await step('Docker da raiz: conta e arquivo continuam lá noutro contêiner', async () => {
      await run(project, ['docker', 'rm', '-f', name])
      await start()
      await comeBack(url)
    })
  } finally {
    for (const command of [
      ['rm', '-f', name],
      ['volume', 'rm', '-f', ...volumes],
      ['rmi', '-f', name],
    ]) {
      await run(project, ['docker', ...command]).catch((error) => console.error(reason(error)))
    }
  }
}

let failed = false
try {
  await step('empacota e cria o projeto', create)
  if (options.package) await step('troca core/ pelo pacote fluxstack', usePackage)
  pointToLocalPackages(join(project, 'package.json'))
  await step('bun install', () => run(project, ['bun', 'install']))
  if (options.package) await step('uma cópia só de elysia, react, vite e @fluxstack/live', async () => oneCopyOfEach())
  const framework = frameworkFiles()
  if (postgres) await step('liga o Postgres do projeto', startDatabase)
  if (options.empty) {
    await step('ainda sem nenhum Live Component: build, bunx tsc --noEmit e a página inicial', async () => {
      await run(project, ['bun', 'run', 'build'])
      await run(project, ['bunx', 'tsc', '--noEmit'])
      await whileRunning(['bun', 'run', 'start'], {}, () => page('/'))
    })
  }
  addUploadComponent()
  if (options.package) await step('bun run make:live', () => run(project, ['bun', 'run', 'make:live', 'Gerado']))
  await step('bunx tsc --noEmit', () => run(project, ['bunx', 'tsc', '--noEmit']))
  await step('bun test', () => run(project, ['bun', 'test']))
  await step('bun run lint', () => run(project, ['bun', 'run', 'lint']))
  await step('bun run dev: página, CSS e JavaScript', () =>
    whileRunning(['bun', 'run', 'dev'], { VITE_PORT: String(port + 1) }, async () => {
      for (const path of [...PAGES, '/src/index.css', '/@vite/client']) await get(path)
      if (options.package) await inBrowser(true)
    }),
  )
  await step('bun run build', () => run(project, ['bun', 'run', 'build']))
  let url = ''
  await step('bun run start: página, API, login, Live por SSE e envio de arquivo', () =>
    whileRunning(['bun', 'run', 'start'], {}, async () => {
      url = await visit()
    }),
  )
  await step('ligado de novo: conta e arquivo continuam lá', () =>
    whileRunning(['bun', 'run', 'start'], {}, () => comeBack(url)),
  )
  if (options.package) await step('produção só com o resultado do build, também no navegador', productionAlone)
  await step(`${FRAMEWORK}/ ficou como veio: tipos, testes, dev, build e produção não gravam nele`, async () =>
    frameworkIsUntouched(framework),
  )
  if (options.docker) {
    await docker()
    await rootImage()
  }
} catch (error) {
  failed = true
  console.error(`\nO ensaio parou em: ${reason(error)}`)
} finally {
  await stopDatabase()
  if (options.keep) console.log(`Projeto em ${project}`)
  else rmSync(work, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 })
}
console.log(`${failed ? 'Falhou' : 'Tudo certo'} em ${((Date.now() - startedAt) / 1000).toFixed(0)} s`)
process.exit(failed ? 1 : 0)
