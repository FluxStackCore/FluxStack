#!/usr/bin/env bun
// Ensaio do `upgrade`: cria um projeto com uma versão que está no npm, usa-o como o dono usaria (página, rota, Live
// Component, plugin, teste, migração, conta), desiste de uma atualização, atualiza de verdade e confere que tudo continua.
// Os dois pacotes desta versão saem de um npm local, ligado aqui: `bunx create-fluxstack@<nova> upgrade`, `bun install` e
// `bun update fluxstack` rodam como rodarão para quem atualiza.
//
//   bun run check:upgrade                              # da 1.26.0, páginas no servidor
//   bun run check:upgrade --mode spa --edit-core       # o dono mudou core/ e config/system, e deixou arquivos em core/
//   bun run check:upgrade --db sqlite                  # a conta e a migração do dono continuam no banco
//   bun run check:upgrade --db postgres                # liga o Postgres do docker-compose.dev.yml do projeto
//   bun run check:upgrade --empty --port 4610
//   bun run check:upgrade --from 1.23.2                # de outra versão (--db e --empty: só da 1.26; até a 1.21, --mode spa)
//   bun run check:upgrade --packages ../pacotes        # .tgz de pacotes @fluxstack/* que ainda não estão no npm
//   bun run check:upgrade --show                       # mostra a tela do upgrade
//   bun run check:upgrade --keep                       # não apaga o projeto no fim (diz onde ele ficou)

import { spawn } from 'child_process'
import { createHash } from 'crypto'
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'fs'
import { tmpdir } from 'os'
import { basename, dirname, join, resolve } from 'path'
import { parseArgs } from 'util'
import type { Browser } from '@playwright/test'
import { renameLiveImports } from '../core/templates/live-imports'
import { compareVersions } from '../core/utils/version-compare'
import { packFramework, readManifest, writeManifest, type Manifest } from './local-framework'

const ROOT = join(import.meta.dir, '..')
const { values: options } = parseArgs({
  options: {
    from: { type: 'string', default: '1.26.0' },
    mode: { type: 'string', default: 'ssr' },
    db: { type: 'string' },
    empty: { type: 'boolean', default: false },
    'edit-core': { type: 'boolean', default: false },
    packages: { type: 'string' },
    port: { type: 'string', default: '3000' },
    show: { type: 'boolean', default: false },
    keep: { type: 'boolean', default: false },
  },
})
const port = Number(options.port)
const site = `http://localhost:${port}`
const ssr = options.mode === 'ssr'
const postgres = options.db === 'postgres'

/** A versão no topo do CHANGELOG: antes de publicar, o número do package.json ainda é o da anterior. */
const [, TARGET = ''] = /^## \[(\d+\.\d+\.\d+)\]/m.exec(readFileSync(join(ROOT, 'CHANGELOG.md'), 'utf-8')) ?? []
const FIX = TARGET.replace(/\d+$/, (patch) => String(Number(patch) + 1))

const work = mkdtempSync(join(realpathSync.native(tmpdir()), 'fluxstack-upgrade-ensaio-'))
const project = join(work, 'projeto')
const temp = join(work, 'tmp')
mkdirSync(temp)
const startedAt = Date.now()

function expect(condition: unknown, what: string): asserts condition {
  if (!condition) throw new Error(what)
}
const reason = (error: unknown) => (error instanceof Error ? error.message : String(error))

// ─── Um npm com a versão nova ────────────────────────────────────────────────

const NPM = 'https://registry.npmjs.org'
const published = new Map<string, { file: string; manifest: Manifest }[]>()

const registry: Bun.Server = Bun.serve({
  port: 0,
  async fetch(request) {
    const { pathname } = new URL(request.url)
    if (pathname.startsWith('/-/local/')) return new Response(Bun.file(join(work, basename(pathname))))
    const name = decodeURIComponent(pathname.slice(1))
    const upstream = await fetch(NPM + pathname, { headers: { accept: request.headers.get('accept') ?? '*/*' } })
    const ours = published.get(name)
    if (!ours) return new Response(upstream.body, { status: upstream.status })
    const known = upstream.ok ? ((await upstream.json()) as { versions: object; 'dist-tags': object }) : undefined
    const versions = Object.fromEntries(
      ours.map(({ file, manifest }) => {
        const integrity = `sha512-${createHash('sha512').update(readFileSync(file)).digest('base64')}`
        const tarball = `http://localhost:${registry.port}/-/local/${basename(file)}`
        return [manifest.version, { ...manifest, dist: { tarball, integrity } }]
      }),
    )
    return Response.json({
      name,
      'dist-tags': { ...known?.['dist-tags'], latest: ours.at(-1)?.manifest.version },
      versions: { ...known?.versions, ...versions },
    })
  },
})

/** Do `.tgz` ao npm local. */
function publish(file: string, manifest: Manifest): void {
  const name = manifest.name ?? ''
  published.set(name, [...(published.get(name) ?? []), { file, manifest }])
}

/** O pacote `create-fluxstack` como o npm o receberia, com o número pedido. */
async function packGenerator(version: string): Promise<void> {
  await run(ROOT, ['bun', 'pm', 'pack', '--destination', work])
  const packed = readdirSync(work).find((name) => name.startsWith('create-fluxstack-'))
  expect(packed, 'bun pm pack não gerou o pacote')
  const copy = join(work, 'package')
  await run(work, ['tar', '-xzf', packed])
  for (const dir of [copy, join(copy, 'core')]) writeManifest(dir, { ...readManifest(dir), version })
  // Depois de trocar o número da versão, ele já é o pedido.
  if (readManifest(ROOT).version !== version)
    edit(join(copy, 'core/utils/version.ts'), [[/'\d+\.\d+\.\d+[^']*'/, `'${version}'`]])
  const file = join(work, `create-fluxstack-${version}.tgz`)
  await run(work, ['tar', '-czf', basename(file), 'package'])
  rmSync(copy, { recursive: true })
  publish(file, { ...readManifest(ROOT), version })
}

/** Os `@fluxstack/*` da pasta de `--packages`. */
async function publishLocalPackages(dir: string): Promise<void> {
  for (const name of readdirSync(dir).filter((file) => /^fluxstack-.+\.tgz$/.test(file))) {
    const file = join(work, name)
    copyFileSync(join(dir, name), file)
    await run(work, ['tar', '-xzf', name, 'package/package.json'])
    publish(file, readManifest(join(work, 'package')))
    rmSync(join(work, 'package'), { recursive: true })
  }
}

const publishFramework = (version: string) =>
  publish(packFramework(work, version), { ...readManifest(join(ROOT, 'core')), version })

// ─── Processos ───────────────────────────────────────────────────────────────

const env = {
  ...process.env,
  // O `bunx` guarda o que baixou na pasta temporária, e o Bun no cache: de uma rodada para outra, viria o pacote velho.
  TMPDIR: temp,
  TEMP: temp,
  TMP: temp,
  BUN_TMPDIR: temp,
  BUN_INSTALL_CACHE_DIR: join(work, 'cache'),
  BUN_CONFIG_REGISTRY: `http://localhost:${registry.port}/`,
  NPM_CONFIG_REGISTRY: `http://localhost:${registry.port}/`,
  GIT_AUTHOR_NAME: 'Dona',
  GIT_AUTHOR_EMAIL: 'dona@exemplo.com',
  GIT_COMMITTER_NAME: 'Dona',
  GIT_COMMITTER_EMAIL: 'dona@exemplo.com',
  SECURITY_CHECK: 'false',
  // Até a 1.23, sem eles o servidor não ligava em produção
  JWT_SECRET: crypto.randomUUID() + crypto.randomUUID(),
  APP_SESSION_SECRET: crypto.randomUUID() + crypto.randomUUID(),
} as Record<string, string>

async function attempt(cwd: string, cmd: string[]): Promise<{ code: number; stdout: string; output: string }> {
  // Em arquivo, e não por pipe: no Windows, a leitura falhava às vezes (UV_EBADF) com o npm local no mesmo processo.
  const said = ['out', 'err'].map((stream) => join(work, `comando.${stream}`))
  const [out = '', err = ''] = said
  // O Bun escreve por cima sem encurtar o arquivo
  for (const file of said) rmSync(file, { force: true })
  const child = Bun.spawn(cmd, { cwd, env, stdin: 'ignore', stdout: Bun.file(out), stderr: Bun.file(err) })
  const code = await child.exited
  const [stdout = '', stderr = ''] = said.map((file) => readFileSync(file, 'utf-8'))
  return { code, stdout, output: (stdout + stderr).replaceAll('\r\n', '\n') }
}

async function run(cwd: string, cmd: string[]): Promise<string> {
  const { code, output } = await attempt(cwd, cmd)
  if (code !== 0) throw new Error(`${cmd.join(' ')} saiu com código ${code}\n${output.slice(-6000)}`)
  return output
}
/** Só o que o Git responde: os avisos dele sobre fim de linha vão para a saída de erro. */
async function git(...args: string[]): Promise<string> {
  const { code, stdout, output } = await attempt(project, ['git', '-c', 'core.quotePath=false', ...args])
  expect(code === 0, `git ${args.join(' ')} saiu com código ${code}\n${output}`)
  return stdout.trim()
}

/** Liga um comando do projeto, usa enquanto ele roda e o desliga, com os processos que ele abriu. */
async function whileRunning(cmd: string[], use: () => Promise<void>): Promise<string> {
  const windows = process.platform === 'win32'
  const busy = await fetch(site).then(
    () => true,
    () => false,
  )
  expect(!busy, `A porta ${port} está ocupada: use --port`)
  const child = spawn(cmd[0] ?? '', cmd.slice(1), {
    cwd: project,
    env: { ...env, PORT: String(port), VITE_PORT: String(port + 1) },
    stdio: ['ignore', 'pipe', 'pipe'],
    detached: !windows,
  })
  let output = ''
  for (const stream of [child.stdout, child.stderr]) stream.on('data', (text: Buffer) => (output += text))
  const exited = new Promise<void>((done) => child.once('close', () => done()))
  const died = exited.then(() => Promise.reject(new Error('o processo terminou antes da hora')))
  died.catch(() => {})
  try {
    await Promise.race([until(async () => (await fetch(`${site}/api/health`)).ok, 'o servidor não respondeu'), died])
    await Promise.race([use(), died])
    return output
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

async function until(done: () => Promise<boolean>, problem: string): Promise<void> {
  const deadline = Date.now() + 90_000
  while (!(await done().catch(() => false))) {
    if (Date.now() > deadline) throw new Error(problem)
    await Bun.sleep(200)
  }
}

// ─── O que o dono fez no projeto ─────────────────────────────────────────────

const read = (path: string) => readFileSync(join(project, path), 'utf-8').replaceAll('\r\n', '\n')
const write = (path: string, text: string) => {
  mkdirSync(dirname(join(project, path)), { recursive: true })
  writeFileSync(join(project, path), text)
}
function edit(file: string, changes: [RegExp | string, string][]): void {
  let text = readFileSync(file, 'utf-8').replaceAll('\r\n', '\n')
  for (const [from, to] of changes) {
    const next = text.replace(from, to)
    expect(next !== text, `${file}: não achei ${from}`)
    text = next
  }
  writeFileSync(file, text)
}
const change = (path: string, ...changes: [RegExp | string, string][]) => edit(join(project, path), changes)

const LIVE = `import { LiveComponent } from '@core/types/types'

export class LiveVotos extends LiveComponent<typeof LiveVotos.defaultState> {
  static componentName = 'LiveVotos'
  static publicActions = ['votar'] as const
  static updatableFields = [] as const
  static defaultState = { votos: 0 }
  async votar() {
    this.state.votos++
    return { votos: this.state.votos }
  }
}
`
// `$ready` chegou ao cliente dos projetos na 1.22.
const READY = compareVersions(options.from, '1.22.0') < 0 ? '$connected' : '$ready'
const SCREEN = `'use client'
import { Live } from '@/core/client'
import { LiveComponentsProvider } from '@fluxstack/live-react'
import { LiveVotos } from '@server/live/LiveVotos'

export function Votos() {
  const votos = Live.use(LiveVotos)
  return (
    <main data-live={typeof LiveComponentsProvider}>
      <h1>Página da dona</h1>
      <button type="button" id="votar" disabled={!votos.${READY}} onClick={() => votos.votar()}>
        Votos: {votos.$state.votos}
      </button>
    </main>
  )
}
`
const PAGE = `import { LivePage } from '../framework/LivePage'
import { Votos } from '../live/Votos'

export default function VotosPage() {
  return (
    <LivePage>
      <Votos />
    </LivePage>
  )
}
`
const ROWS: Record<string, [string, string]> = {
  sqlite: [
    "import { db } from '@server/db'\n",
    "() => db().query<{ texto: string }, []>('SELECT texto FROM recados').all().map((row) => row.texto)",
  ],
  postgres: [
    "import { sql } from '@server/db'\n",
    'async () => (await sql<{ texto: string }[]>`SELECT texto FROM recados`).map((row) => row.texto)',
  ],
}
const [ROWS_IMPORT, ROWS_QUERY] = ROWS[options.db ?? ''] ?? ['', "() => ['primeiro recado']"]
const ROUTE = `import { Elysia, t } from 'elysia'
${ROWS_IMPORT}
export const recadosRoutes = new Elysia({ prefix: '/recados' }).get('/', ${ROWS_QUERY}, {
  response: t.Array(t.String()),
  detail: { tags: ['Recados'], summary: 'Recados', description: 'Os recados do site' },
})
`
const PLUGIN = `import type { FluxStack, PluginContext } from '@core/plugins/types'

export const avisosPlugin: FluxStack.Plugin = {
  name: 'avisos',
  version: '1.0.0',
  setup: (context: PluginContext) => context.logger.info('plugin da dona no ar'),
}
`
const TEST = `import { expect, it } from 'bun:test'
import { LiveVotos } from '@server/live/LiveVotos'

it('o componente da dona', () => expect(LiveVotos.defaultState).toEqual({ votos: 0 }))
`

// Os testes do projeto eram do Vitest até a 1.23; antes da 1.23.1, o `bun run test` não os achava.
const usesVitest = compareVersions(options.from, '1.24.0') < 0
const hasTests = compareVersions(options.from, '1.23.1') >= 0

/** Arquivos que são só dela: têm de chegar ao fim iguais. */
const OWN: Record<string, string> = {
  'app/server/live/LiveVotos.ts': LIVE,
  'app/client/src/live/Votos.tsx': SCREEN,
  'app/server/routes/recados.routes.ts': ROUTE,
  'plugins/avisos/index.ts': PLUGIN,
  ...(ssr && { 'app/client/src/pages/votos.tsx': PAGE }),
  ...(hasTests && { 'tests/votos.test.ts': usesVitest ? TEST.replace("'bun:test'", "'vitest'") : TEST }),
  ...(options.db && {
    'app/server/db/migrations/0009_recados.sql':
      "CREATE TABLE recados (id INTEGER PRIMARY KEY, texto TEXT NOT NULL);\nINSERT INTO recados (id, texto) VALUES (1, 'primeiro recado');\n",
  }),
}

/** Linhas dela em arquivos do modelo, coladas nas que a versão nova mexe. */
const OWN_LINES: Record<string, string[]> = {
  'app/server/routes/index.ts': ["import { recadosRoutes } from './recados.routes'", '  .use(recadosRoutes)'],
  'app/server/index.ts': ["import { avisosPlugin } from '../../plugins/avisos'", '  .use(avisosPlugin)'],
  'config/system/swagger.config.ts': ["  { name: 'Recados', description: 'Os recados do site' },"],
  ...(!ssr && { 'app/client/src/App.tsx': ['        <Route path="/votos" element={<Votos />} />'] }),
}

const CORE_FILES = ['core/plugins/built-in/swagger/index.ts', 'core/cli/index.ts']
const LEFT_IN_CORE = 'core/rascunho.log'

/** Um arquivo de config/system em que ela mudou um padrão. O valor vai para o .env depois. */
const CONFIG = 'config/system/session.config.ts'

async function useTheProject(): Promise<void> {
  for (const [path, text] of Object.entries(OWN)) write(path, text)
  const [routeImport = '', routeUse = ''] = OWN_LINES['app/server/routes/index.ts'] ?? []
  const routes = read('app/server/routes/index.ts')
  // No lugar natural: logo depois do último import de rota, e do último .use()
  const lastRoute = [...routes.matchAll(/^import .* from '\.\/\w+\.routes'\n/gm)].at(-1)?.[0] ?? ''
  const lastUse = [...routes.matchAll(/^ {2}\.use\(\w+\)$/gm)].at(-1)?.[0] ?? ''
  change(
    'app/server/routes/index.ts',
    [lastRoute, `${lastRoute}${routeImport}\n`],
    [new RegExp(`${RegExp.escape(lastUse)}(?![\\s\\S]*${RegExp.escape(lastUse)})`), `${lastUse}\n${routeUse}`],
  )
  const [pluginImport = '', pluginUse = ''] = OWN_LINES['app/server/index.ts'] ?? []
  change(
    'app/server/index.ts',
    [/^import .* from .*\n(?!import .*initAuth)/m, `$&${pluginImport}\n`],
    [/^ {2}\.use\(swaggerPlugin.*\n/m, `${pluginUse}\n$&`],
  )
  if (existsSync(join(project, 'config/system/swagger.config.ts'))) {
    const tag = OWN_LINES['config/system/swagger.config.ts']?.[0] ?? ''
    change('config/system/swagger.config.ts', [/(export const swaggerTags\b[\s\S]*?\n)(\])/, `$1${tag}\n$2`])
  } else delete OWN_LINES['config/system/swagger.config.ts']
  const [route = ''] = OWN_LINES['app/client/src/App.tsx'] ?? []
  if (route) {
    change(
      'app/client/src/App.tsx',
      [/^import /m, "import { Votos } from './live/Votos'\nimport "],
      [/^ *<Route path="\*"/m, `${route}\n$&`],
    )
  }
  if (!options['edit-core']) return
  change(CORE_FILES[0] ?? '', [/^(import .*\n)(?!import)/m, "$1\nconsole.log('[dona] swagger mudado')\n"])
  change(CORE_FILES[1] ?? '', [/$/, '\n// mudança da dona\n'])
  change(CONFIG, [/(SESSION_(?:LIFETIME|TTL|MAX_AGE|TIMEOUT)\w*', )\d+/, '$11800'])
  write(LEFT_IN_CORE, 'anotações que o Git ignora\n')
  // O .gitignore dos primeiros modelos não conhecia o `.log`
  write('.git/info/exclude', `${LEFT_IN_CORE}\n`)
}

// ─── O que o visitante faz ───────────────────────────────────────────────────

const account = { email: 'dona@exemplo.com', password: 'senha-do-ensaio-1' }

/** Entra pela API como o site faz, com o token CSRF. */
async function enter(route: 'login' | 'register'): Promise<void> {
  const csrf = await fetch(`${site}/api/__csrf`)
  const { token = '' } = (await csrf.json().catch(() => ({}))) as { token?: string }
  const cookie = csrf.headers
    .getSetCookie()
    .map((text) => text.split(';')[0])
    .join('; ')
  const response = await fetch(`${site}/api/auth/${route}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-csrf-token': token, cookie, origin: site },
    body: JSON.stringify(route === 'register' ? { name: 'Dona', ...account } : account),
  })
  expect(response.ok, `POST /api/auth/${route} respondeu ${response.status}: ${await response.text()}`)
}

/** O Chromium do Playwright ou, sem ele, o Chrome ou o Edge da máquina. */
async function openBrowser(): Promise<Browser> {
  const { chromium } = await import('@playwright/test')
  for (const channel of [undefined, 'chrome', 'msedge']) {
    const browser = await chromium.launch(channel ? { channel } : {}).catch(() => undefined)
    if (browser) return browser
  }
  throw new Error('nenhum navegador abriu (bunx playwright install chromium)')
}

/** O site da dona, com o que ela fez: a rota, a página e o Live Component no navegador, sem erro no console. */
async function visit(version: string, accounts: 'register' | 'login'): Promise<void> {
  const health = (await (await fetch(`${site}/api/health`)).json()) as { version: string }
  // Até a 1.23.0, o build trocava a versão do framework pela do app.
  const known = compareVersions(version, '1.23.0') > 0
  expect(!known || health.version === version, `/api/health diz ${health.version}, e não ${version}`)
  const notes = await (await fetch(`${site}/api/recados`)).text()
  expect(notes === '["primeiro recado"]', `/api/recados respondeu ${notes}`)
  await enter(accounts)
  const browser = await openBrowser()
  try {
    const tab = await browser.newPage()
    const errors: string[] = []
    tab.on('pageerror', (error) => errors.push(error.message))
    tab.on('console', (message) => {
      if (message.type() === 'error') errors.push(`${message.text()} ${message.location().url}`)
    })
    for (const path of ['/', '/votos']) {
      const response = await tab.goto(site + path, { timeout: 60_000 })
      expect(response?.ok(), `${path} respondeu ${response?.status()}`)
      await tab.locator('h1').first().waitFor()
    }
    await tab.locator('#votar:enabled').click({ timeout: 30_000 })
    await tab.getByText('Votos: 1').waitFor({ timeout: 15_000 })
    expect(errors.length === 0, `erros no navegador:\n${errors.join('\n')}`)
  } finally {
    await browser.close()
  }
}

// ─── A atualização ───────────────────────────────────────────────────────────

let generator = TARGET
async function upgrade(...flags: string[]): Promise<{ code: number; output: string }> {
  const result = await attempt(project, ['bunx', `create-fluxstack@${generator}`, 'upgrade', ...flags])
  if (options.show) console.log(`--- upgrade ${flags.join(' ')}\n${result.output}---`)
  return result
}

/** Aplica até o fim, fazendo em cada conflito o que a tela manda. Devolve tudo o que ela disse. */
async function apply(...flags: string[]): Promise<string> {
  let { code, output } = await upgrade(...flags)
  const conflicts = (await git('diff', '--name-only', '--diff-filter=U')).split('\n').filter(Boolean).sort()
  const entry = 'app/server/index.ts'
  // Até a 1.22 esse arquivo era outro, e as linhas dela não se juntam sozinhas.
  const old = compareVersions(options.from, '1.23.0') < 0
  const expected = [...(options['edit-core'] ? [CONFIG, ...CORE_FILES] : []), ...(old ? [entry] : [])].sort()
  expect(conflicts.join() === expected.join(), `conflitos: ${conflicts.join(', ') || 'nenhum'}\n${output}`)
  if (old) {
    await git('checkout', '--theirs', '--', entry)
    const [ownImport = '', ownUse = ''] = OWN_LINES[entry] ?? []
    change(entry, [/^import /m, `${ownImport}\nimport `], [/^ {2}\.use\(swaggerPlugin/m, `${ownUse}\n$&`])
    await git('add', entry)
  }
  if (options['edit-core']) {
    for (const command of [
      /^ {4}git (diff \S+ \S+ -- core)$/m,
      /^ {4}git (rm .+)$/m,
      /git (checkout --theirs -- .+)$/m,
    ]) {
      const [, args] = command.exec(output) ?? []
      expect(args, `a tela não disse o comando ${command}:\n${output}`)
      const said = await git(...args.split(' '))
      if (args.startsWith('diff'))
        expect(said.includes('+// mudança da dona'), `${args} não mostra a mudança:\n${said}`)
    }
    await git('add', CONFIG)
  }
  if (conflicts.length > 0) {
    const rest = await upgrade('--continue', ...flags)
    code = rest.code
    output += rest.output
  }
  expect(code === 0, `o upgrade saiu com código ${code}\n${output}`)
  expect(!existsSync(join(project, 'core')), `a pasta core/ ficou no projeto\n${output}`)
  expect(output.includes('chega com bun update fluxstack'), `a tela não diz como atualizar dali em diante:\n${output}`)
  return output
}

/** Roda os comandos de "Para desistir", como estão na tela. */
async function giveUp(output: string): Promise<void> {
  const [, commands = ''] = /[\s\S]*Para desistir e voltar a como estava:\n((?: {2}\S.*\n?)+)/.exec(output) ?? []
  expect(commands.includes('git switch'), `não achei os comandos de desistir:\n${output}`)
  for (const command of commands.trim().split('\n')) await run(project, command.trim().split(' '))
}

/** Cada arquivo do projeto, fora o que se instala ou se gera. */
function files(): Map<string, string> {
  const found = new Map<string, string>()
  for (const name of new Bun.Glob('**/*').scanSync({ cwd: project, dot: true })) {
    const path = name.replaceAll('\\', '/')
    if (/(^|\/)(node_modules|\.git|dist|\.fluxstack|\.live-stubs|data|logs)\//.test(path)) continue
    // No Windows, o Git grava os dois fins de linha conforme o core.autocrlf
    found.set(path, readFileSync(join(project, name)).toString('latin1').replaceAll('\r\n', '\n'))
  }
  return found
}

function sameFiles(before: Map<string, string>, what: string): void {
  const after = files()
  const changed = [...new Set([...before.keys(), ...after.keys()])].filter(
    (path) => before.get(path) !== after.get(path),
  )
  expect(changed.length === 0, `${what}: ${changed.slice(0, 20).join(', ')}`)
}

/** O que ela escreveu continua lá, e nenhum arquivo dela foi mexido. */
async function ownStays(): Promise<void> {
  // Só os imports do Live mudam: o pacote que eles pediam saiu.
  for (const [path, text] of Object.entries(OWN)) expect(read(path) === renameLiveImports(text), `${path} mudou`)
  for (const [path, lines] of Object.entries(OWN_LINES)) {
    for (const line of lines) expect(read(path).split('\n').includes(line), `${path} perdeu a linha: ${line}`)
  }
  expect((await git('status', '--porcelain')) === '', 'sobrou mudança sem commit')
}

async function typesTestsBuild(): Promise<void> {
  await run(project, ['bunx', 'tsc', '--noEmit'])
  if (hasTests) await run(project, ['bun', 'run', 'test', ...(usesVitest ? ['--run'] : [])])
  await run(project, ['bun', 'run', 'build'])
}

const composeName = process.env.COMPOSE_PROJECT_NAME ?? 'fluxstack-ensaio-upgrade'
const devCompose = (...args: string[]) =>
  run(project, ['docker', 'compose', '-p', composeName, '-f', 'docker-compose.dev.yml', ...args])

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

let failed = false
let ownDatabase = false
try {
  console.log(`${options.from} → ${TARGET}`)
  await step('empacota o gerador e o framework', async () => {
    await packGenerator(TARGET)
    publishFramework(TARGET)
    if (options.packages) await publishLocalPackages(resolve(options.packages))
  })
  await step(`cria o projeto com bunx create-fluxstack@${options.from}`, async () => {
    const flags = [
      ...(compareVersions(options.from, '1.22.0') < 0 ? [] : ['--mode', options.mode]),
      ...(options.db ? ['--db', options.db] : []),
      ...(options.empty ? ['--empty'] : []),
    ]
    await run(work, ['bunx', `create-fluxstack@${options.from}`, 'projeto', ...flags])
    await useTheProject()
    await git('add', '-A')
    await git('commit', '-qm', 'o site da dona')
  })
  const branch = await git('branch', '--show-current')
  if (postgres) {
    await step('liga o Postgres do projeto', async () => {
      env.POSTGRES_PORT = String(port + 2)
      const [, url = ''] = /^DATABASE_URL=(.+)$/m.exec(read('.env')) ?? []
      env.DATABASE_URL = url.replace(':5432/', `:${port + 2}/`)
      ownDatabase = true
      await devCompose('up', '-d', '--wait')
    })
  }
  await step(`na ${options.from}: tipos, testes, build e o site no navegador`, async () => {
    await typesTestsBuild()
    await whileRunning(['bun', 'run', 'start'], () => visit(options.from, 'register'))
    // O mesmo build grava o número num arquivo que está no Git
    if (await git('status', '--porcelain')) {
      await git('add', '-A')
      await git('commit', '-qm', 'build')
    }
  })
  const before = files()

  await step('--dry-run: o plano, sem escrever nada', async () => {
    const { code, output } = await upgrade('--dry-run')
    const leavesCore = compareVersions(options.from, '1.27.0') < 0
    expect(code === 0 && output.includes('O framework sai da pasta core/') === leavesCore, output)
    expect(/Imports do Live[^\n]*\n {2}app\/client\/src\/live\/Votos\.tsx/.test(output), output)
    sameFiles(before, 'o --dry-run mexeu em')
  })
  await step('atualiza e desiste: o projeto volta a ser o que era', async () => {
    const output = await apply('--no-checks')
    await run(project, ['bun', 'install'])
    await run(project, ['bun', 'run', 'build'])
    await giveUp(output)
    sameFiles(before, 'depois de desistir, estão diferentes')
    const state = `${await git('status', '--porcelain')}\n${await git('branch')}`.trim()
    expect(state === `* ${branch}`, `o Git não voltou: ${state}`)
    await typesTestsBuild()
    await whileRunning(['bun', 'run', 'start'], () => visit(options.from, options.db ? 'login' : 'register'))
  })
  await step(`atualiza para a ${TARGET}, com bun install, tipos, testes e build`, async () => {
    const output = await apply()
    for (const check of ['bun install', 'tipos', 'testes', 'build']) expect(output.includes(`ok: ${check}`), output)
    expect(output.includes('Pronto no branch'), output)
    // Projeto SPA de antes da 1.22: a tela manda escrever o modo no .env
    if (output.includes('ponha RSC_ENABLED=false no .env')) write('.env', `${read('.env')}\nRSC_ENABLED=false\n`)
    expect(output.includes(LEFT_IN_CORE) === options['edit-core'], `a sobra em core/ não foi dita:\n${output}`)
    await ownStays()
  })
  await step('o site atualizado, em produção e no dev: página, rota, Live, plugin e conta', async () => {
    const login = options.db ? 'login' : 'register'
    await whileRunning(['bun', 'run', 'start'], () => visit(TARGET, login))
    const output = await whileRunning(['bun', 'run', 'dev'], () => visit(TARGET, login))
    expect(output.includes('plugin da dona no ar'), `o plugin da dona não ligou:\n${output}`)
  })
  await step('aceita; outro upgrade não tem o que fazer', async () => {
    const pending = await upgrade()
    expect(pending.code === 0 && pending.output.includes(`Este branch já está na ${TARGET}`), pending.output)
    await git('switch', '-q', branch)
    await git('merge', '-q', `fluxstack-upgrade-${TARGET}`)
    await git('branch', '-d', `fluxstack-upgrade-${TARGET}`)
    const again = await upgrade()
    expect(again.code === 0 && again.output.includes('Nada a fazer'), again.output)
    expect(again.output.includes('chega com bun update fluxstack'), again.output)
    expect(!existsSync(join(project, 'core')), 'a pasta core/ voltou ao aceitar')
    await ownStays()
  })
  await step(`bun update fluxstack: a ${FIX} chega sem mudar arquivo do projeto`, async () => {
    publishFramework(FIX)
    // O Bun guarda por uns minutos a lista de versões
    const cache = join(work, 'cache')
    for (const name of readdirSync(cache).filter((name) => name.endsWith('.npm'))) rmSync(join(cache, name))
    await run(project, ['bun', 'update', 'fluxstack'])
    expect(readManifest(join(project, 'node_modules/fluxstack')).version === FIX, `a ${FIX} não foi instalada`)
    const changed = (await git('diff', '--name-only')).split('\n').filter((path) => path !== 'package.json')
    expect(changed.join() === 'bun.lock', `mudou: ${changed.join(', ')}`)
    await packGenerator(FIX)
    generator = FIX
    await git('commit', '-qam', 'fluxstack atualizado')
    const { code, output } = await upgrade()
    expect(code === 0 && output.includes('Os arquivos do projeto são os mesmos'), output)
    await run(project, ['bun', 'run', 'build'])
    await whileRunning(['bun', 'run', 'start'], () => visit(FIX, options.db ? 'login' : 'register'))
  })
} catch (error) {
  failed = true
  console.error(`\nO ensaio parou em: ${reason(error)}`)
} finally {
  if (ownDatabase)
    await devCompose('down', '--volumes', '--remove-orphans').catch((error) => console.error(reason(error)))
  await registry.stop(true)
  if (options.keep) console.log(`Projeto em ${project}`)
  else {
    try {
      rmSync(work, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 })
    } catch (error) {
      console.error(`Não consegui apagar ${work}: ${reason(error)}`)
    }
  }
}
console.log(`${failed ? 'Falhou' : 'Tudo certo'} em ${((Date.now() - startedAt) / 1000).toFixed(0)} s`)
process.exit(failed ? 1 : 0)
