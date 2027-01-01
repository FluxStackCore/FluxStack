/**
 * Atualiza um projeto já criado: `bunx create-fluxstack@latest upgrade` (e `bun run cli upgrade`, que chama o mesmo).
 *
 * O framework fica copiado no projeto, então atualizar é um merge de três lados:
 *   - base:   o projeto como o gerador da versão antiga o fez (criado de novo, a partir do npm);
 *   - próprio: o projeto como está;
 *   - novo:   o projeto como o gerador desta versão o faz.
 * A base criada de novo dispensa o primeiro commit: serve para quem perdeu o histórico, nunca teve Git ou já atualizou.
 *
 * Tudo é ensaiado num repositório temporário, que só lê os objetos do Git do projeto. É o ensaio que diz o que vai
 * mudar; com `dryRun`, para aí e nada foi escrito no projeto. Depois, o mesmo commit é aplicado num branch novo.
 */

import { spawnSync } from 'child_process'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { basename, join, posix, relative, resolve } from 'path'
import { isJsonObject } from '../utils/json'
import { FLUXSTACK_VERSION } from '../utils/version'
import { compareVersions, isVersion } from '../utils/version-compare'
import {
  createProject,
  FRAMEWORK_ROOT,
  readJson,
  toPackageName,
  type ProjectDatabase,
  type RenderMode,
} from './create-project'
import { mergePackageJson } from './merge-package-json'
import { projectNotes } from './upgrade-notes'
import {
  accountsPending,
  generatorNamePending,
  liveFieldsPending,
  replacedConfigPending,
  SYSTEM_CONFIG,
  systemConfigPending,
  textCodePending,
} from './upgrade-pending'

const BRANCH_PREFIX = 'fluxstack-upgrade-'
const VERSION_FILE = 'core/utils/version.ts'
const OLDEST_SUPPORTED = '1.20.0'
const TYPED_LINKS_SINCE = '1.26.0'
/** Na 1.26 a escolha dos links conferidos era o padrão deste arquivo; depois dela, uma linha do package.json. */
const TYPED_LINKS_FILE = 'config/system/build.config.ts'

/**
 * Reescritos a cada dev ou build: vale sempre o da versão nova, e nunca são uma mudança do dono. As listas do Live
 * ficaram aqui até a 1.26; desde a 1.27 estão em `.fluxstack/`, que o Git do projeto não vê.
 */
const GENERATED = /^(core\/utils\/version|(core\/server|app\/server)\/live\/auto-generated-(components|rooms))\.ts$/

const GENERATED_LISTS = ['core', 'app'].flatMap((dir) =>
  ['components', 'rooms'].map((list) => `${dir}/server/live/auto-generated-${list}.ts`),
)

const GENERATED_UNTRACKED = /^\?\? (.*\/)?(core|app)\/server\/live\/auto-generated-(components|rooms)\.ts$/

const isPublished = (version: string) => isVersion(version) && compareVersions(version, OLDEST_SUPPORTED) >= 0
const FROM_HELP = 'Se a versão não for essa, diga a certa com --from <versão>.'

export class UpgradeError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'UpgradeError'
  }
}

export interface TemplateRequest {
  version: string
  /** Pasta que ainda não existe; o nome dela é o do projeto. */
  path: string
  mode: RenderMode
  db: ProjectDatabase | undefined
  /** Criado com `--empty`: base e novo também vêm sem os exemplos. */
  empty: boolean
  /** O projeto já conferia os links? Se não, o código dele ganharia erros de tipo. */
  typedLinks?: boolean
}

export interface UpgradeOptions {
  projectPath: string
  /** Versão de que o projeto partiu, quando `core/utils/version.ts` não diz a verdade. */
  from?: string | undefined
  dryRun?: boolean
  /** Tipos, testes e build no fim (padrão true). */
  checks?: boolean
  log?: (line: string) => void
  /** Chamado com o plano já na tela. Sem ele, segue. */
  confirm?: () => Promise<boolean>
  /** Trocados nos testes. */
  createOld?: (request: TemplateRequest) => void | Promise<void>
  createNew?: (request: TemplateRequest) => void | Promise<void>
  targetVersion?: string
  changelog?: string
}

export type UpgradeStatus = 'current' | 'planned' | 'cancelled' | 'conflicts' | 'checks-failed' | 'done'

// ─── Comandos ────────────────────────────────────────────────────────────────

interface CommandResult {
  ok: boolean
  stdout: string
  stderr: string
}

function run(command: string, args: string[], cwd: string, env: Record<string, string> = {}): CommandResult {
  const inherited = { ...process.env }
  // Rodando de dentro de um hook do Git, estas apontariam para o repositório errado.
  for (const name of ['GIT_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE', 'GIT_PREFIX']) delete inherited[name]
  const { status, stdout, stderr, error } = spawnSync(command, args, {
    cwd,
    env: { ...inherited, ...env },
    encoding: 'utf-8',
    maxBuffer: 256 * 1024 * 1024,
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true,
  })
  return { ok: status === 0, stdout: stdout ?? '', stderr: error?.message ?? stderr ?? '' }
}

/** GIT_OPTIONAL_LOCKS: nem `git status` regrava o índice do projeto. */
const tryGit = (cwd: string, args: string[], env: Record<string, string> = {}) =>
  run('git', ['-c', 'core.quotePath=false', ...args], cwd, {
    GIT_OPTIONAL_LOCKS: '0',
    GIT_LFS_SKIP_SMUDGE: '1',
    ...env,
  })

function git(cwd: string, args: string[], env?: Record<string, string>): string {
  const { ok, stdout, stderr } = tryGit(cwd, args, env)
  if (!ok) throw new UpgradeError(`git ${args[0]} falhou:\n${stderr.trim() || stdout.trim()}`)
  return stdout.replace(/\r?\n$/, '')
}

const nulList = (output: string) => output.split('\0').filter(Boolean)

// ─── O projeto ───────────────────────────────────────────────────────────────

/** O Git do projeto, ou `undefined` se não há nenhum commit com ele. */
function projectGit(path: string): { objects: string; prefix: string } | undefined {
  if (!tryGit(path, ['cat-file', '-e', 'HEAD:./package.json']).ok) return undefined
  return {
    objects: resolve(path, git(path, ['rev-parse', '--git-path', 'objects'])),
    prefix: git(path, ['rev-parse', '--show-prefix']).replace(/\/$/, ''),
  }
}

/** A partir da 1.27 o framework vem do pacote, e a versão do modelo fica no package.json. */
function templateOf(packageJson: string): string | undefined {
  const pkg: unknown = packageJson ? JSON.parse(packageJson) : undefined
  const template = isJsonObject(pkg) && isJsonObject(pkg.fluxstack) ? pkg.fluxstack.template : undefined
  return typeof template === 'string' ? template : undefined
}

function readVersion(path: string): string {
  const template = templateOf(textOf(join(path, 'package.json')))
  if (template) return template
  const file = join(path, VERSION_FILE)
  const version = existsSync(file) && /FLUXSTACK_VERSION = '([^']+)'/.exec(readFileSync(file, 'utf-8'))?.[1]
  if (!version || !existsSync(join(path, 'package.json'))) {
    throw new UpgradeError(
      `Aqui não há um projeto FluxStack (falta ${VERSION_FILE}). Rode dentro da pasta do projeto.\n` +
        'Se esta é a pasta e só o arquivo falta, diga a versão em que o projeto foi criado: upgrade --from 1.23.2\n' +
        'Para criar um projeto chamado "upgrade": create-fluxstack ./upgrade',
    )
  }
  return version
}

/**
 * A versão pelos arquivos que o projeto tem, da mais nova para a mais velha; `undefined` a partir da 1.23.1.
 * Até a 1.23.0, `version.ts` não é confiável: `bun run build` trocava a versão do framework pela do app, e a 1.20.0 e
 * a 1.22.0 saíram com o número de outra. Dentro de cada linha, o framework é o mesmo.
 */
function versionFromFiles(path: string): string | undefined {
  const has = (file: string) => existsSync(join(path, file))
  if (has('core/build/runtime-dependencies.ts')) return undefined
  if (has('core/build/prerender.ts')) return '1.23.0'
  if (has('core/plugins/built-in/rsc/index.ts')) return '1.22.1'
  // Até a 1.18 o runtime de plugins ficava em core/
  if (has('core/plugins/registry.ts') || !has('core/plugins/built-in/live-components/index.ts')) return undefined
  return has('core/client/hooks/useLiveUpload.ts') ? '1.20.1' : '1.21.1'
}

function detectVersion(path: string, log: (line: string) => void): string {
  const declared = readVersion(path)
  const found = versionFromFiles(path)
  const line = (version: string) => version.split('.').slice(0, 2).join('.')
  if (!found || (isPublished(declared) && line(declared) === line(found))) return declared
  log(`${VERSION_FILE} diz ${declared}, mas os arquivos são da ${found}: até a 1.23.0, o build trocava esse número.`)
  log(`${FROM_HELP}\n`)
  return found
}

/** Até a 1.21 não havia páginas no servidor. */
const onlySpa = (version: string) => compareVersions(version, '1.22.0') < 0

const rscEnabled = (path: string, file: string) =>
  existsSync(join(path, file)) ? /^RSC_ENABLED=(\w+)/m.exec(readFileSync(join(path, file), 'utf-8'))?.[1] : undefined

/** As variáveis do `.env` do projeto; sem ele, as do `.env.example`. Só para saber quais notas valem: nada é mostrado. */
function envValues(path: string): Map<string, string> {
  const file = ['.env', '.env.example'].map((name) => join(path, name)).find((name) => existsSync(name))
  const lines = file ? readFileSync(file, 'utf-8').matchAll(/^([A-Z][A-Z0-9_]*)=(.*)$/gm) : []
  return new Map([...lines].map(([, name = '', value = '']) => [name, value.trim().replace(/^(['"])(.*)\1$/, '$2')]))
}

/** Projeto SPA cujo `.env` não diz isso: sem a linha, a versão nova liga as páginas no servidor. */
const spaWithoutLine = (path: string) =>
  rscEnabled(path, '.env.example') === 'false' && rscEnabled(path, '.env') === undefined

/** As escolhas feitas ao criar: com as mesmas, base e novo só diferem no que o framework mudou. */
function creationChoices(path: string, version: string): { name: string } & Omit<TemplateRequest, 'version' | 'path'> {
  const pkg = readJson(join(path, 'package.json'))
  const described = /^(\S+) - FluxStack application$/.exec(String(pkg.description ?? ''))?.[1]
  // A 1.22 só escrevia o modo no .env. Dele, só esta linha interessa.
  const rendering = rscEnabled(path, '.env.example') ?? rscEnabled(path, '.env')
  const entry = join(path, 'app/server/index.ts')
  return {
    name: toPackageName(described ?? String(pkg.name ?? basename(path))),
    mode: rendering === 'false' || onlySpa(version) ? 'spa' : 'ssr',
    db: databaseOf(existsSync(entry) ? readFileSync(entry, 'utf-8') : ''),
    empty: isJsonObject(pkg.fluxstack) && pkg.fluxstack.empty === true,
    typedLinks: hasTypedLinks(path, version),
  }
}

/** Quem chegou à 1.26 pelo `upgrade` ficou com os links conferidos desligados, e o modelo dela os traz ligados. */
function hasTypedLinks(path: string, version: string): boolean {
  if (compareVersions(version, TYPED_LINKS_SINCE) < 0) return false
  const file = join(path, TYPED_LINKS_FILE)
  return !existsSync(file) || !readFileSync(file, 'utf-8').includes("config.boolean('TYPED_LINKS', false)")
}

/** Deixa o modelo da 1.26 como o projeto que os tem desligados: essa linha não é uma mudança do dono. */
function turnOffTypedLinks(path: string): void {
  const file = join(path, TYPED_LINKS_FILE)
  if (!existsSync(file)) return
  const source = readFileSync(file, 'utf-8')
  writeFileSync(file, source.replace("config.boolean('TYPED_LINKS', true)", "config.boolean('TYPED_LINKS', false)"))
}

function databaseOf(entry: string): ProjectDatabase | undefined {
  if (entry.includes('new SqliteUserProvider()')) return 'sqlite'
  return entry.includes('new PostgresUserProvider()') ? 'postgres' : undefined
}

function createOldFromNpm({ version, path, mode, db, empty }: TemplateRequest): void {
  const parent = join(path, '..')
  // `--mode` nasceu na 1.22, `--db` na 1.24, `--empty` na 1.26 (só quem o tem no package.json chega aqui com ele)
  const extra = onlySpa(version) ? [] : ['--mode', mode, ...(db ? ['--db', db] : []), ...(empty ? ['--empty'] : [])]
  const { ok, stdout, stderr } = run(
    process.execPath,
    ['x', `create-fluxstack@${version}`, basename(path), '--no-install', '--no-git', ...extra],
    parent,
  )
  if (!ok || !existsSync(join(path, 'package.json'))) {
    throw new UpgradeError(`Não consegui criar a base com create-fluxstack@${version}:\n${(stdout + stderr).trim()}`)
  }
}

async function createFromThisVersion({ path, mode, db, empty, typedLinks = true }: TemplateRequest): Promise<void> {
  await createProject({
    projectName: basename(path),
    cwd: join(path, '..'),
    mode,
    db,
    empty,
    typedLinks,
    install: false,
    git: false,
  })
}

// ─── O ensaio ────────────────────────────────────────────────────────────────

interface Conflict {
  path: string
  reason: string
}

interface Picked {
  conflicts: Conflict[]
  /** Apagado de um lado e mudado do outro, onde vale a escolha do dono. */
  kept: Conflict[]
}

/**
 * Traz o commit da versão nova. Fora das pastas do framework, arquivo que o dono apagou continua apagado, e arquivo
 * dele que saiu do modelo continua: são telas e exemplos, que o framework não usa. Página de exemplo que virou outra
 * também: vale a dele. As telas com `_` valem para o site, e o conflito nelas é para ele decidir.
 */
const FRAMEWORK = /^(core|config|app\/client\/src\/framework)\//
const PAGE = /^app\/client\/src\/pages\/(.+\/)?[^_/][^/]*$/

/** Arquivos do framework que viraram outro, do projeto, e que o Git não reconhece como o mesmo. */
const MOVED: Record<string, string> = {
  'app/client/src/framework/RscNav.tsx': 'app/client/src/components/SiteHeader.tsx',
}

const textOf = (file: string) => (existsSync(file) ? readFileSync(file, 'utf-8') : '')

/**
 * O que dizer a mais de um conflito, pelo arquivo.
 * @param root pasta em que a versão nova já foi aplicada, com as marcas do conflito
 */
function conflictAdvice(root: string, path: string): string[] {
  // 1.27: os campos do framework saíram de `config/system`, e o que o dono mudou não tem mais onde ficar no arquivo.
  if (SYSTEM_CONFIG.test(path) && existsSync(join(root, 'core', path))) {
    return [
      `os campos agora moram em core/${path}, que vem com o framework. Fique com o arquivo novo: git checkout --theirs -- ${path}`,
      'e leve o que você mudou: valor padrão vai para o .env; campo seu vai para um config/<nome>.config.ts seu',
    ]
  }
  // 1.27: os textos de /swagger chegam ao plugin por opção. Com a linha antiga nada falha, e eles somem da página.
  if (path === 'app/server/index.ts') {
    const incoming = [...textOf(join(root, path)).matchAll(/^=======\r?\n([\s\S]*?)^>>>>>>> /gm)]
    if (incoming.some(([, text = '']) => /\bswagger(Plugin\.with|Intro)\b/.test(text))) {
      return [
        'no Swagger, fique com a linha nova, .use(swaggerPlugin.with({ ... })), e com o import de @config/system/swagger.config;',
        'com .use(swaggerPlugin), /swagger abre sem a introdução e sem a explicação dos grupos',
      ]
    }
  }
  return []
}

function pick(cwd: string, commit: string, prefix = ''): Picked {
  // O CR: um arquivo com os dois fins de linha não fica igual a nenhum dos lados, e seria um conflito do começo ao fim.
  const options = ['-Xignore-cr-at-eol', ...(prefix ? [`-Xsubtree=${prefix}`] : [])]
  const result = tryGit(cwd, ['-c', 'merge.directoryRenames=false', 'cherry-pick', ...options, commit])
  if (result.ok) return { conflicts: [], kept: [] }

  const stages = new Map<string, Set<string>>()
  for (const entry of nulList(git(cwd, ['ls-files', '-u', '-z', '--full-name']))) {
    const [info = '', path = ''] = entry.split('\t')
    stages.set(path, (stages.get(path) ?? new Set()).add(info.slice(-1)))
  }
  if (stages.size === 0) throw new UpgradeError(`git cherry-pick falhou:\n${result.stderr.trim()}`)

  const picked: Picked = { conflicts: [], kept: [] }
  const root = git(cwd, ['rev-parse', '--show-toplevel'])
  for (const [fullPath, sides] of stages) {
    const path = prefix ? fullPath.slice(prefix.length + 1) : fullPath
    const [mine, theirs] = [sides.has('2'), sides.has('3')]
    if (GENERATED.test(path)) {
      git(root, theirs ? ['checkout', '--theirs', '--', fullPath] : ['rm', '-q', '--cached', '--', fullPath])
      if (theirs) git(root, ['add', '-f', '--', fullPath])
      else rmSync(join(root, fullPath), { force: true })
      continue
    }
    if (mine && theirs && PAGE.test(path)) {
      git(root, ['checkout', '--ours', '--', fullPath])
      git(root, ['add', '-f', '--', fullPath])
      picked.kept.push({ path, reason: 'os dois lados mudaram, e a página é sua' })
      continue
    }
    if (mine && theirs) {
      picked.conflicts.push({ path, reason: 'os dois lados mudaram as mesmas linhas' })
      continue
    }
    const reason = mine ? 'você mudou, a versão nova apagou' : 'você apagou, a versão nova mudou'
    if (FRAMEWORK.test(path) || (!mine && !theirs)) {
      picked.conflicts.push({ path, reason })
      continue
    }
    // -f: a versão nova pode ignorar a pasta de um arquivo que o projeto guarda no Git.
    git(root, mine ? ['add', '-f', '--', fullPath] : ['rm', '-q', '--cached', '--', fullPath])
    if (!mine) rmSync(join(root, fullPath), { force: true })
    picked.kept.push({ path, reason })
  }
  if (picked.conflicts.length === 0) git(cwd, ['-c', 'core.editor=true', 'cherry-pick', '--continue'])
  return picked
}

const listFiles = (dir: string) =>
  readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => relative(dir, join(entry.parentPath, entry.name)).replaceAll('\\', '/'))

/** Fim de linha igual ao do projeto: um CRLF a mais faria do arquivo inteiro uma mudança. */
function matchLineEndings(dir: string, crlf: Set<string>): void {
  for (const path of listFiles(dir)) {
    const content = readFileSync(join(dir, path))
    if (content.includes(0)) continue
    const before = content.toString('utf-8')
    const lf = before.replaceAll('\r\n', '\n')
    const after = crlf.has(path) ? lf.replaceAll('\n', '\r\n') : lf
    if (after !== before) writeFileSync(join(dir, path), after)
  }
}

const ALIASES: [string, string][] = [
  ['@client/', 'app/client/'],
  ['@server/', 'app/server/'],
  ['@shared/', 'app/shared/'],
  ['@app/', 'app/'],
]
const withoutExtension = (path: string) => path.replace(/(\/index)?\.tsx?$/, '')

/**
 * Tira da versão nova os arquivos de app/ e tests/ que ela acrescenta e que importam um exemplo que o dono apagou (ou
 * outro tirado aqui): sem o exemplo, nem os tipos passariam.
 */
function dropOrphans(dirs: { old: string; next: string }, deleted: string[]): string[] {
  const gone = new Set(deleted.map(withoutExtension))
  const old = new Set(listFiles(dirs.old))
  const added = listFiles(dirs.next).filter((path) => /^(app|tests)\/.*\.tsx?$/.test(path) && !old.has(path))
  const dropped: string[] = []
  const usesGone = (path: string) =>
    [...readFileSync(join(dirs.next, path), 'utf-8').matchAll(/(?:from|import)\s*\(?\s*['"]([^'"]+)['"]/g)].some(
      ([, name = '']) => {
        const alias = ALIASES.find(([prefix]) => name.startsWith(prefix))
        if (!alias && !name.startsWith('.')) return false
        const target = alias ? alias[1] + name.slice(alias[0].length) : posix.join(posix.dirname(path), name)
        return gone.has(withoutExtension(target))
      },
    )
  for (let found = true; found; ) {
    const orphans = added.filter((path) => !dropped.includes(path) && usesGone(path))
    for (const path of orphans) {
      rmSync(join(dirs.next, path))
      gone.add(withoutExtension(path))
    }
    dropped.push(...orphans)
    found = orphans.length > 0
  }
  return dropped
}

const USES_VITEST = /from\s+['"]vitest['"]|@vitest-environment/

/**
 * O dono segue no Vitest: os testes do modelo antigo, que rodam nele, ficam como eram, e os que a versão nova traz
 * para o `bun test` não vêm. Juntos, os dois não rodam com um comando só.
 */
function keepVitestTests(dirs: { old: string; next: string }): void {
  const inVitest = (dir: string, path: string) => USES_VITEST.test(readFileSync(join(dir, path), 'utf-8'))
  const old = new Set(listFiles(dirs.old))
  for (const path of listFiles(dirs.next).filter((path) => path.startsWith('tests/'))) {
    if (!readFileSync(join(dirs.next, path), 'utf-8').includes("'bun:test'")) continue
    if (old.has(path) && inVitest(dirs.old, path))
      writeFileSync(join(dirs.next, path), readFileSync(join(dirs.old, path)))
    else if (!old.has(path)) rmSync(join(dirs.next, path))
  }
  for (const path of old) {
    if (/^vitest\.config\.[cm]?[jt]s$/.test(path) && !existsSync(join(dirs.next, path))) {
      writeFileSync(join(dirs.next, path), readFileSync(join(dirs.old, path)))
    }
  }
}

interface Rehearsal extends Picked {
  /** Novos na versão nova, mas feitos em cima de um exemplo que o dono apagou. */
  orphans: string[]
  repo: string
  /** Commit com o que a versão nova muda, sobre a base. */
  commit: string
  /** [letra do Git, caminho] do projeto para o resultado. */
  changes: [string, string][]
  /** Mudados pelos dois lados e juntados sem conflito. */
  joined: string[]
  packageNotes: string[]
  /** O que o dono mudou ou criou em relação ao modelo de que partiu. */
  mine: string[]
  /** O que ele apagou. */
  deleted: string[]
  /** As linhas que ele escreveu nos arquivos de código: sem as do modelo que estavam no mesmo arquivo. */
  ownLines: string
  /** Os comandos dos scripts do `package.json` já juntado. */
  scripts: string[]
}

function rehearse(
  temp: string,
  projectPath: string,
  source: { objects: string } | undefined,
  dirs: { old: string; next: string },
  message: string,
): Rehearsal {
  const repo = join(temp, 'repo')
  mkdirSync(join(temp, 'no-hooks'))
  git(temp, ['init', '-q', repo])
  const projectConfig = (key: string) => tryGit(projectPath, ['config', key]).stdout.trim()
  const settings = {
    'core.autocrlf': 'false',
    'core.longpaths': 'true',
    'core.hooksPath': join(temp, 'no-hooks'),
    'commit.gpgsign': 'false',
    'user.name': projectConfig('user.name') || 'FluxStack',
    'user.email': projectConfig('user.email') || 'fluxstack@localhost',
  }
  for (const [key, value] of Object.entries(settings)) git(repo, ['config', key, value])

  const treeOf = (dir: string, autocrlf = 'false') => {
    const env = { GIT_DIR: join(repo, '.git'), GIT_WORK_TREE: dir, GIT_INDEX_FILE: join(temp, 'tree-index') }
    rmSync(env.GIT_INDEX_FILE, { force: true })
    git(dir, ['-c', `core.autocrlf=${autocrlf}`, '-c', 'core.safecrlf=false', 'add', '-A', '.'], env)
    return git(dir, ['write-tree'], env)
  }
  const commitOf = (tree: string, ...parents: string[]) =>
    git(repo, ['commit-tree', tree, ...parents.flatMap((parent) => ['-p', parent]), '-m', message])

  let ownTree: string
  if (source) {
    writeFileSync(join(repo, '.git/objects/info/alternates'), `${source.objects.replaceAll('\\', '/')}\n`)
    ownTree = git(projectPath, ['rev-parse', 'HEAD:./'])
  } else {
    // Os mesmos bytes que o `startGit` vai guardar: no Windows, o Git troca CRLF por LF ao guardar.
    ownTree = treeOf(projectPath, projectConfig('core.autocrlf') || 'false')
  }
  const own = commitOf(ownTree)
  git(repo, ['checkout', '-q', '--detach', own])

  const crlf = new Set(
    nulList(git(repo, ['ls-files', '--eol', '-z']))
      .filter((line) => /^i\/(crlf|mixed)/.test(line))
      .map((line) => line.slice(line.indexOf('\t') + 1)),
  )
  for (const dir of [dirs.old, dirs.next]) {
    // O bun.lock é sempre o do projeto; o `bun install` acrescenta o que faltar.
    for (const file of ['bun.lock', '.env']) rmSync(join(dir, file), { force: true })
    matchLineEndings(dir, crlf)
  }

  const [oldPackage, nextPackage] = [
    readJson(join(dirs.old, 'package.json')),
    readJson(join(dirs.next, 'package.json')),
  ]
  const ownText = readFileSync(join(repo, 'package.json'), 'utf-8')
  writeFileSync(join(dirs.old, 'package.json'), ownText)
  const base = commitOf(treeOf(dirs.old))

  const mine = nulList(git(repo, ['diff', '--name-only', '--no-renames', '--diff-filter=AM', '-z', base, own]))
  const myCode = mine
    .filter((path) => /\.[cm]?[jt]sx?$/.test(path))
    .map((path) => readFileSync(join(repo, path), 'utf-8'))
  const isUsed = (name: string) =>
    myCode.some((code) => [`'${name}'`, `"${name}"`, `'${name}/`, `"${name}/`].some((text) => code.includes(text)))
  const keepVitest = myCode.some((code) => USES_VITEST.test(code))
  if (keepVitest) keepVitestTests(dirs)
  const { merged, notes: packageNotes } = mergePackageJson(
    oldPackage,
    readJson(join(repo, 'package.json')),
    nextPackage,
    isUsed,
    { keepVitest },
  )
  const indent = /^([ \t]+)"/m.exec(ownText)?.[1] ?? '  '
  const mergedText = `${JSON.stringify(merged, null, indent)}\n`
  writeFileSync(
    join(dirs.next, 'package.json'),
    crlf.has('package.json') ? mergedText.replaceAll('\n', '\r\n') : mergedText,
  )

  const deleted = nulList(git(repo, ['diff', '--name-only', '--no-renames', '--diff-filter=D', '-z', base, own]))
  const orphans = dropOrphans(dirs, deleted)
  const commit = commitOf(treeOf(dirs.next), base)
  git(repo, ['branch', 'fluxstack', commit])
  const picked = pick(repo, commit)

  const pairs = nulList(git(repo, ['diff', '--name-status', '--no-renames', '-z', own]))
  const changes: [string, string][] = []
  for (let i = 0; i + 1 < pairs.length; i += 2) changes.push([pairs[i] ?? '', pairs[i + 1] ?? ''])
  const inConflict = new Set(picked.conflicts.map(({ path }) => path))
  const joined = changes
    .filter(([status, path]) => status === 'M' && mine.includes(path) && !inConflict.has(path) && !GENERATED.test(path))
    .map(([, path]) => path)
  const code = mine.filter((path) => /\.[cm]?[jt]sx?$/.test(path))
  const ownLines =
    code.length === 0
      ? ''
      : git(repo, ['diff', '-U0', '--no-renames', base, own, '--', ...code])
          .split('\n')
          // Linha que é só comentário não usa nada
          .filter(
            (line) =>
              line.startsWith('+') &&
              !line.startsWith('+++') &&
              !/^\+\s*(\/\/|\/\*(?!.*\*\/\s*\S)|\*(\s|\/(?!\s*\S)|$))/.test(line),
          )
          .join('\n')
  const scripts = Object.values(isJsonObject(merged.scripts) ? merged.scripts : {}).map(String)
  return { ...picked, orphans, repo, commit, changes, joined, packageNotes, mine, deleted, ownLines, scripts }
}

// ─── Texto ───────────────────────────────────────────────────────────────────

const envNames = (dir: string) => {
  const file = join(dir, '.env.example')
  const text = existsSync(file) ? readFileSync(file, 'utf-8') : ''
  return new Set([...text.matchAll(/^#? ?([A-Z][A-Z0-9_]+)=/gm)].map((match) => match[1] ?? ''))
}

/** @param dryRun lista todos os arquivos e já diz o que fazer em cada conflito: nada vai ser aplicado depois */
function describePlan(
  plan: Rehearsal,
  dirs: { old: string; next: string },
  mode: RenderMode,
  dryRun: boolean,
): string[] {
  const count = (status: string) => plan.changes.filter(([found]) => found === status).length
  const lines = [`Arquivos: ${count('M')} mudam, ${count('A')} novos, ${count('D')} saem.`]
  const list = (title: string, items: string[]) => {
    if (items.length > 0) lines.push('', title, ...items.map((item) => `  ${item}`))
  }
  if (dryRun)
    list(
      'Todos:',
      plan.changes.map(([status, path]) => `${status} ${path}`),
    )
  list('Você mudou e a versão nova também; o Git juntou os dois:', plan.joined)
  list('package.json:', plan.packageNotes)
  list(
    'Fica como você deixou:',
    plan.kept.map(({ path, reason }) => `${path} (${reason})`),
  )
  list('Novos, mas não vieram: usam um exemplo que você apagou:', plan.orphans)
  if (mode === 'ssr')
    list(
      'Páginas novas, que passam a existir no seu site (apague as que não quiser):',
      plan.changes
        .filter(([status, path]) => status === 'A' && /^app\/client\/src\/pages\/(.*\/)?[^_/A-Z][^/]*\.tsx$/.test(path))
        .map(([, path]) => path),
    )
  const [before, after] = [envNames(dirs.old), envNames(dirs.next)]
  const added = [...after].filter((name) => !before.has(name))
  const removed = [...before].filter((name) => !after.has(name))
  list('O seu .env não muda. No .env.example:', [
    ...(added.length > 0 ? [`novas: ${added.join(', ')}`] : []),
    ...(removed.length > 0 ? [`saíram: ${removed.join(', ')}`] : []),
  ])
  list(
    'Conflitos, que você resolve:',
    plan.conflicts.flatMap(({ path, reason }) => [
      `${path} (${reason})`,
      ...(dryRun ? conflictAdvice(plan.repo, path).map((line) => `  ${line}`) : []),
    ]),
  )
  return lines
}

const SPA_LINE =
  'Falta uma linha sua: ponha RSC_ENABLED=false no .env, aqui e no servidor. Sem ela, o projeto deixa de ser SPA.'

const cli = (version: string) => `bunx create-fluxstack@${version} upgrade`

const undoLines = (origin: string, branch: string) => [
  'Para desistir e voltar a como estava:',
  `  git reset --hard`,
  `  git switch ${origin}`,
  `  git branch -D ${branch}`,
  // A lista que o `@fluxstack/live` escreve no dev, e que o .gitignore da versão antiga pode não conhecer. O resto do
  // que a versão nova gera fica em `.fluxstack/`, que se tira do Git sozinha.
  '  git clean -fq -- app/server/live/auto-generated-components.ts',
  '  bun install',
]

// ─── Atualização ─────────────────────────────────────────────────────────────

const originKey = (branch: string) => `branch.${branch}.fluxstackFrom`
/** O dono tinha mudado `app/server/auth/index.ts`: no fim, confere se as contas dele não foram parar na memória. */
const AUTH_FILE = 'app/server/auth/index.ts'
const authChangedKey = (branch: string) => `branch.${branch}.fluxstackAuthChanged`
/** Posta quando as conferências passam: sem ela, falta um --continue. */
const checkedKey = (branch: string) => `branch.${branch}.fluxstackChecked`

/** Atualização começada: o branch em que ela está e de onde saiu. */
function pendingUpgrade(path: string): { branch: string; origin: string } | undefined {
  const branch = tryGit(path, ['symbolic-ref', '--short', 'HEAD']).stdout.trim()
  if (!branch.startsWith(BRANCH_PREFIX)) return undefined
  const origin = tryGit(path, ['config', originKey(branch)]).stdout.trim()
  return origin ? { branch, origin } : undefined
}

/** O commit da versão nova já está no branch. Os arquivos da pasta não respondem: podem ter parado no meio. */
function isApplied(path: string, branch: string): boolean {
  const version = branch.slice(BRANCH_PREFIX.length)
  return (
    templateOf(tryGit(path, ['show', 'HEAD:./package.json']).stdout) === version ||
    tryGit(path, ['show', `HEAD:./${VERSION_FILE}`]).stdout.includes(`'${version}'`)
  )
}

/** Interrompida enquanto o Git escrevia: há arquivos novos que ele ainda não conhece, e talvez a trava dele. */
function interruptedLines(path: string, { branch, origin }: { branch: string; origin: string }): string[] {
  const lock = resolve(path, git(path, ['rev-parse', '--git-path', 'index.lock']))
  const [title = '', reset = '', ...rest] = undoLines(origin, branch)
  return [
    `A atualização parou enquanto escrevia os arquivos, no branch ${branch}. Não dá para continuar dali.`,
    title,
    ...(existsSync(lock) ? [`  rm "${lock.replaceAll('\\', '/')}"`] : []),
    reset,
    '  git clean -fd        (apaga o que não está no Git nem no .gitignore; antes de atualizar não havia nada assim)',
    ...rest,
    'Depois, rode a atualização de novo.',
  ]
}

const isPicking = (path: string) => tryGit(path, ['rev-parse', '-q', '--verify', 'CHERRY_PICK_HEAD']).ok

function requireCleanTree(path: string): void {
  // Quem desistiu de uma atualização para a 1.26 ou anterior pode ter ficado com as listas que ela gerava, e que o
  // .gitignore antigo não conhece.
  const lines = git(path, ['status', '--porcelain'])
    .split('\n')
    .filter((line) => line && !GENERATED_UNTRACKED.test(line))
  if (lines.length === 0) return
  throw new UpgradeError(
    `Há mudanças sem commit. Faça um commit (ou git stash -u) e rode de novo:\n${lines.slice(0, 10).join('\n')}` +
      (lines.length > 10 ? `\n... e mais ${lines.length - 10}` : ''),
  )
}

function requireIdentity(path: string): void {
  if (tryGit(path, ['var', 'GIT_COMMITTER_IDENT']).ok) return
  throw new UpgradeError(
    'O Git não sabe quem você é. Rode git config --global user.name "Seu nome" e git config --global user.email "voce@exemplo.com"',
  )
}

/** Projeto sem Git: guarda como ele está, para poder comparar e voltar. */
function startGit(path: string, version: string): void {
  if (!existsSync(join(path, '.git'))) git(path, ['init', '-q'])
  requireIdentity(path)
  git(path, ['-c', 'core.safecrlf=false', 'add', '-A', '.'])
  git(path, ['commit', '-q', '-m', `chore: projeto antes de atualizar o FluxStack ${version}`])
}

export async function upgradeProject(options: UpgradeOptions): Promise<UpgradeStatus> {
  const log = options.log ?? (() => {})
  const projectPath = resolve(options.projectPath)
  const target = options.targetVersion ?? FLUXSTACK_VERSION
  if (!tryGit(projectPath, ['--version']).ok) throw new UpgradeError('A atualização precisa do Git instalado.')

  if (!options.from) readVersion(projectPath)
  const pending = pendingUpgrade(projectPath)
  if (pending) {
    const { branch, origin } = pending
    if (tryGit(projectPath, ['config', checkedKey(branch)]).ok) {
      log(
        `Este branch já está na ${branch.slice(BRANCH_PREFIX.length)}. Para aceitar: git switch ${origin} && git merge ${branch}`,
      )
      return 'current'
    }
    if (!isPicking(projectPath) && !isApplied(projectPath, branch)) {
      throw new UpgradeError(interruptedLines(projectPath, pending).join('\n'))
    }
    throw new UpgradeError(
      [
        `Há uma atualização pela metade no branch ${branch}.`,
        `Para continuar: ${cli(branch.slice(BRANCH_PREFIX.length))} --continue`,
        ...undoLines(origin, branch),
      ].join('\n'),
    )
  }

  const from = options.from ?? detectVersion(projectPath, log)
  if (!isVersion(from)) throw new UpgradeError(`Versão inválida: ${from}. Use --from 1.23.2, por exemplo.`)
  if (compareVersions(from, OLDEST_SUPPORTED) < 0) {
    throw new UpgradeError(
      `O projeto está na ${from}, e a atualização automática começa na ${OLDEST_SUPPORTED}. ${FROM_HELP}`,
    )
  }
  if (compareVersions(from, target) >= 0) {
    log(`O projeto já está na ${from}; esta é a ${target}. Nada a fazer. ${FROM_HELP}`)
    return 'current'
  }

  const source = projectGit(projectPath)
  const branch = BRANCH_PREFIX + target
  if (!source && !existsSync(join(projectPath, '.gitignore'))) {
    throw new UpgradeError('O projeto não tem Git nem .gitignore. Crie um .gitignore com node_modules/ e .env antes.')
  }
  if (source && !options.dryRun) {
    requireCleanTree(projectPath)
    requireIdentity(projectPath)
    if (tryGit(projectPath, ['rev-parse', '-q', '--verify', `refs/heads/${branch}`]).ok) {
      throw new UpgradeError(
        `O branch ${branch} já existe. Junte-o (git merge ${branch}) ou apague-o: git branch -D ${branch}`,
      )
    }
  }

  const temp = mkdtempSync(join(tmpdir(), 'fluxstack-upgrade-'))
  try {
    const { name, ...choices } = creationChoices(projectPath, from)
    const dirs = { old: join(temp, 'old', name), next: join(temp, 'new', name) }
    for (const dir of Object.values(dirs)) mkdirSync(join(dir, '..'), { recursive: true })
    log(`FluxStack ${from} → ${target}. Comparando o projeto com a ${from} original...`)
    await (options.createOld ?? createOldFromNpm)({ version: from, path: dirs.old, ...choices })
    if (!choices.typedLinks) turnOffTypedLinks(dirs.old)
    await (options.createNew ?? createFromThisVersion)({ version: target, path: dirs.next, ...choices })

    const { mode } = choices
    const plan = rehearse(temp, projectPath, source, dirs, `chore: FluxStack ${from} para ${target}`)
    log('')
    for (const line of describePlan(plan, dirs, mode, options.dryRun === true)) log(line)
    const changelogFile = join(FRAMEWORK_ROOT, 'CHANGELOG.md')
    const changelog = options.changelog ?? (existsSync(changelogFile) ? readFileSync(changelogFile, 'utf-8') : '')
    // O ensaio já tem o projeto como vai ficar: o script que a versão nova tira do package.json não é pendência
    const pending = [
      liveFieldsPending(projectPath),
      generatorNamePending(plan.repo),
      textCodePending(plan.repo),
    ].filter((lines) => lines.length > 0)
    const notes = projectNotes(changelog, from, target, {
      mode,
      db: choices.db,
      target,
      changed: [...plan.mine, ...plan.deleted],
      code: plan.ownLines,
      scripts: plan.scripts,
      pending: pending.flat(),
      env: envValues(projectPath),
      exists: (path) => existsSync(join(projectPath, path)),
    })
    const list = (title: string, items: string[]) => {
      if (items.length === 0) return
      log(`\n${title} (${items.length}):`)
      for (const item of items) log(`  - ${item}`)
    }
    list(`Precisa fazer, pelo que há no seu projeto`, notes.must)
    list('Bom saber', notes.know)
    if (notes.must.length + notes.know.length + notes.checked > 0) {
      if (notes.checked > 0) {
        log(
          `\nOutras ${notes.checked} mudanças são acusadas pelos tipos, pelo build ou pelo servidor ao ligar, com o que fazer.`,
        )
      }
      log(
        `Tudo o que mudou entre a ${from} e a ${target}: https://github.com/FluxStackCore/FluxStack/blob/main/CHANGELOG.md`,
      )
    }
    if (mode === 'spa' && rscEnabled(projectPath, '.env') === undefined) log(`\n${SPA_LINE}`)

    if (options.dryRun) {
      if (pending.length > 0) log('\nDepois de atualizar, vai faltar você fazer:')
      for (const lines of pending) for (const [i, line] of lines.entries()) log(i === 0 ? `\n${line}` : line)
      log('\n--dry-run: nada foi escrito no projeto.')
      if (source && git(projectPath, ['status', '--porcelain'])) log('As mudanças sem commit não entraram na conta.')
      return 'planned'
    }
    if (options.confirm && !(await options.confirm())) return 'cancelled'

    if (!source) startGit(projectPath, from)
    const symbolic = tryGit(projectPath, ['symbolic-ref', '-q', '--short', 'HEAD']).stdout.trim()
    const origin = symbolic || git(projectPath, ['rev-parse', 'HEAD'])
    git(projectPath, ['fetch', '-q', '--no-tags', plan.repo, 'refs/heads/fluxstack'])
    git(projectPath, ['switch', '-q', '-c', branch])
    git(projectPath, ['config', originKey(branch), symbolic ? origin : `--detach ${origin}`])
    if (plan.mine.includes(AUTH_FILE)) git(projectPath, ['config', authChangedKey(branch), 'true'])
    log(`\nAplicando no branch ${branch}...`)
    const { conflicts } = pick(projectPath, plan.commit, source?.prefix)
    // Já: o .gitignore novo não as conhece, e o `git add` de quem resolve os conflitos as levaria.
    removeStaleLists(projectPath)
    if (conflicts.length > 0) {
      log(`\n${conflicts.length} arquivo(s) para você resolver:`)
      const before = symbolic || origin
      for (const { path, reason } of conflicts) {
        log(`  ${path} (${reason})`)
        const advice = conflictAdvice(projectPath, path)
        for (const line of advice) log(`    ${line}`)
        const deleted = reason.startsWith('você mudou, a versão nova apagou')
        if (deleted) {
          const moved = MOVED[path]
          log(
            `    ${moved ? `agora é ${moved}: refaça lá o que você tinha mudado` : 'se a sua mudança ainda vale, refaça-a no arquivo que ficou no lugar'}`,
          )
        }
        // Numa subpasta de um repositório maior, os caminhos do modelo e os do projeto não batem
        if ((deleted || advice.length > 0) && !source?.prefix) {
          log(`    a sua mudança: git diff ${plan.commit.slice(0, 12)}^ ${before} -- ${path}`)
        }
      }
      for (const line of [
        '',
        'O resto já está no lugar. Em cada um, escolha entre o seu trecho (<<<<<<<) e o novo (>>>>>>>), ou apague o arquivo.',
        'Depois:',
        '  git add <arquivo>      (ou git rm <arquivo>)',
        `  ${cli(target)} --continue`,
        '',
        ...undoLines(git(projectPath, ['config', originKey(branch)]), branch),
      ]) {
        log(line)
      }
      return 'conflicts'
    }
    return finish(projectPath, options, log)
  } finally {
    rmSync(temp, { recursive: true, force: true, maxRetries: 5 })
  }
}

/** Retoma depois dos conflitos, ou de uma interrupção na instalação ou nas conferências. */
export function continueUpgrade(options: UpgradeOptions): UpgradeStatus {
  const log = options.log ?? (() => {})
  const path = resolve(options.projectPath)
  const pending = pendingUpgrade(path)
  if (!pending) throw new UpgradeError('Não há atualização começada neste branch.')

  if (isPicking(path)) {
    const unresolved = nulList(git(path, ['diff', '--name-only', '--diff-filter=U', '-z']))
    const marked = tryGit(path, ['diff', '--cached', '--check'])
      .stdout.split('\n')
      .filter((line) => line.includes('leftover conflict marker'))
    if (unresolved.length > 0 || marked.length > 0) {
      throw new UpgradeError(
        `Ainda falta resolver (e dar git add):\n${[...unresolved, ...marked].map((line) => `  ${line}`).join('\n')}`,
      )
    }
    git(path, ['-c', 'core.editor=true', 'cherry-pick', '--continue'])
  } else if (!isApplied(path, pending.branch)) {
    throw new UpgradeError(interruptedLines(path, pending).join('\n'))
  }
  return finish(path, options, log)
}

/**
 * As listas geradas pela versão antiga, que o Git ignora, ainda importam o Live Component que o dono apagou, e o
 * `tsc` as lê. As de core/ ninguém refaz: as da versão nova ficam em `.fluxstack/`.
 */
function removeStaleLists(path: string): void {
  for (const name of GENERATED_LISTS) {
    if (!tryGit(path, ['ls-files', '--error-unmatch', '--', name]).ok) rmSync(join(path, name), { force: true })
  }
}

/** Dependências, tipos, testes e build, e como aceitar ou desistir. */
function finish(path: string, options: UpgradeOptions, log: (line: string) => void): UpgradeStatus {
  const { branch, origin } = pendingUpgrade(path) ?? { branch: '', origin: '' }
  // Sem o aviso de segurança: a saída daqui não aparece, e ele é uma vez por dia. CI: o Vitest não fica esperando.
  const missingLine = spaWithoutLine(path)
  removeStaleLists(path)
  const env = { SECURITY_CHECK: 'false', CI: 'true', ...(missingLine ? { RSC_ENABLED: 'false' } : {}) }
  const failed: string[] = []
  const step = (title: string, args: string[]) => {
    log(`  ${title}...`)
    const { ok, stdout, stderr } = run(process.execPath, args, path, env)
    log(`  ${ok ? 'ok' : 'FALHOU'}: ${title}`)
    if (ok) return
    failed.push(title)
    log(`${stdout}\n${stderr}`.trim().split('\n').slice(-25).join('\n'))
  }

  if (options.checks !== false) {
    log('\nConferindo:')
    step('bun install', ['install'])
    if (git(path, ['status', '--porcelain', '--', 'bun.lock'])) {
      git(path, ['add', '--', 'bun.lock'])
      git(path, ['commit', '-q', '-m', 'chore: bun.lock da versão nova do FluxStack', '--', 'bun.lock'])
    }
    if (failed.length === 0) {
      const { scripts } = readJson(join(path, 'package.json'))
      step('tipos', ['x', 'tsc', '--noEmit'])
      if (isJsonObject(scripts) && scripts.test) step('testes', ['run', 'test'])
      step('build', ['run', 'build'])
    }
  } else log('\nFalta: bun install, bunx tsc --noEmit, bun run test e bun run build.')

  if (failed.length === 0) git(path, ['config', checkedKey(branch), 'true'])
  if (missingLine) log(`\n${SPA_LINE}`)
  const pending = [
    liveFieldsPending(path),
    tryGit(path, ['config', authChangedKey(branch)]).ok ? accountsPending(path) : [],
    systemConfigPending(path),
    replacedConfigPending(path),
    generatorNamePending(path),
    textCodePending(path),
  ].filter((lines) => lines.length > 0)
  if (pending.length > 0) {
    log('\nFalta você fazer. Tipos, testes e build não acusam nada disto:')
    for (const lines of pending) for (const [i, line] of lines.entries()) log(i === 0 ? `\n${line}` : line)
  }
  const accept = `  git switch ${origin} && git merge ${branch}`
  if (failed.length > 0) {
    log(
      `\nOs arquivos já são da versão nova, mas falhou: ${failed.join(', ')}. Corrija, faça o commit e confira de novo com:\n  ${cli(branch.slice(BRANCH_PREFIX.length))} --continue`,
    )
  } else if (pending.length > 0) {
    log(
      `\nOs arquivos já são da versão nova, no branch ${branch}. Faça o que falta acima, abra o site, confira e aceite:\n${accept}`,
    )
  } else log(`\nPronto no branch ${branch}. Abra o site, confira e aceite:\n${accept}`)
  log('')
  for (const line of undoLines(origin, branch)) log(line)
  return failed.length > 0 ? 'checks-failed' : 'done'
}
