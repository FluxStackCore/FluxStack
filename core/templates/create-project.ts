/**
 * Gerador de projetos FluxStack — IMPLEMENTAÇÃO ÚNICA.
 *
 * Usado pelos dois pontos de entrada:
 *   - `create-fluxstack.ts` (bin do pacote npm: `bunx create-fluxstack my-app`)
 *   - `core/cli/commands/create.ts` (`flux create my-app` / `bun run create`)
 *
 * O projeto recebe o modelo: `app/`, `config/`, `package.json`, `bun.lock`,
 * `tsconfig.json`, `vite.config.ts` e `bunfig.toml` REAIS do repo (versões
 * testadas), em vez de um package.json sintético. O framework (`core/`) não é
 * copiado: vem do pacote `fluxstack`, da mesma versão, e o que no repo aponta
 * para `core/` passa a apontar para ele (`pointToPackage()`).
 *
 * O que NÃO é copiado: `CLAUDE.md` e `LLMD/` do repo (falam deste
 * repositório). O projeto novo recebe um `CLAUDE.md` curto gerado aqui.
 *
 * Módulo sem UI: quem chama injeta um `CreateProjectReporter` (spinner no bin,
 * buildLogger no comando `create`). Os prompts interativos ficam em
 * `promptCreateOptions()` para os dois pontos de entrada usarem igual.
 */

import { basename, dirname, join, relative, resolve } from 'path'
import {
  cpSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'fs'
import { fileURLToPath } from 'url'
import { isJsonObject, type JsonObject } from '../utils/json'
import { FLUXSTACK_VERSION } from '../utils/version'
import { editFile, type Edit } from './edit-file'
import { removeExamples, withoutExampleLinks } from './empty-project'

/** Modo de renderização do projeto criado. */
export type RenderMode = 'spa' | 'ssr'

/** Banco que já vem ligado às contas, sessões e tarefas. */
export type ProjectDatabase = 'sqlite' | 'postgres'

export interface CreateProjectOptions {
  /** Nome/caminho do projeto; "." (ou caminho terminado em "/" ou "/.") = diretório atual. */
  projectName: string
  /** Padrão: 'ssr' (RSC é o modo oficial). */
  mode?: RenderMode
  /** Sem ele, contas e sessões ficam na memória. */
  db?: ProjectDatabase | undefined
  /** Sem os exemplos: ver empty-project.ts. */
  empty?: boolean
  /** Link para página que não existe é erro de tipo (padrão true). O `upgrade` não liga num projeto que não o tinha. */
  typedLinks?: boolean
  /** Rodar `bun install` (padrão true). */
  install?: boolean
  /** `git init` + commit inicial (padrão true). */
  git?: boolean
  /** Diretório base para resolver `projectName` (padrão `process.cwd()`). */
  cwd?: string
  /** Onde o projeto vai ficar, quando é gerado noutra pasta para comparar (o `upgrade`). Padrão: a pasta em que é criado. */
  home?: string
  /** Raiz do framework a copiar (padrão: raiz deste repo). */
  frameworkRoot?: string
  reporter?: CreateProjectReporter
}

export interface CreateProjectResult {
  projectPath: string
  /** Nome usado no package.json. */
  packageName: string
  isCurrentDir: boolean
  mode: RenderMode
  installed: boolean
  gitInitialized: boolean
}

/** Saída de progresso — cada ponto de entrada decide como exibir. */
export interface CreateProjectReporter {
  start(message: string): void
  succeed(message: string): void
  fail(message: string): void
  warn(message: string): void
  info(message: string): void
}

export class CreateProjectError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'CreateProjectError'
  }
}

const silentReporter: CreateProjectReporter = {
  start: () => {},
  succeed: () => {},
  fail: () => {},
  warn: () => {},
  info: () => {},
}

/** Raiz do repo FluxStack (este arquivo fica em core/templates/). */
export const FRAMEWORK_ROOT = fileURLToPath(new URL('../..', import.meta.url))

/** Itens copiados do repo para o projeto novo. CLAUDE.md/LLMD ficam de fora de propósito. */
export const FILES_TO_COPY = [
  'app',
  'config',
  'plugins',
  'bun.lock',
  'package.json',
  'tsconfig.json',
  'vite.config.ts',
  'bunfig.toml',
  'biome.json',
  // Para a CLI do shadcn/ui: sem ele, ela trata o projeto como SPA e grava os componentes fora de app/client.
  'components.json',
  '.env.example',
  // Para as plataformas que montam a imagem a partir do Git: o do build fica em dist/, que não vai para lá.
  'Dockerfile',
  '.dockerignore',
] as const

/** Diretórios nunca copiados (em qualquer nível). */
const COPY_EXCLUDES = new Set(['node_modules', 'dist', '.vite', '.cache'])

/** Lista que o dev gera na pasta de quem cria o projeto a partir do repositório. */
const GENERATED_LIST = /^auto-generated-components\.ts$/

/** O pacote com o framework. O número dele é o do `create-fluxstack`. */
const FRAMEWORK_PACKAGE = 'fluxstack'

/** Scripts do package.json do repo que dependem de arquivos não copiados, ou que só servem ao framework. */
const SCRIPTS_TO_DROP = /^(typecheck:api|test:|check:|create$|sync-version$)/

/** Só o gerador usa. */
const GENERATOR_DEPENDENCIES = ['ora', '@types/prompts']

/** Vem com o framework, mas quem escreve um plugin também o importa: o projeto continua a declará-lo. */
const PLUGIN_DEPENDENCY = '@fluxstack/plugin-kit'

/** Os testes do repo rodam no Vitest; os do projeto, no `bun test`, que abre `bun:sqlite`. */
const DEV_DEPENDENCIES_TO_DROP = /^(vitest|@vitest\/.+|jsdom|@testing-library\/.+|@playwright\/test|ioredis)$/

export function isRenderMode(value: unknown): value is RenderMode {
  return value === 'spa' || value === 'ssr'
}

export function isProjectDatabase(value: unknown): value is ProjectDatabase {
  return value === 'sqlite' || value === 'postgres'
}

// ─── Resolução do destino ────────────────────────────────────────────────────

export interface ProjectTarget {
  projectPath: string
  isCurrentDir: boolean
  displayName: string
}

/**
 * - "."            → diretório atual
 * - "path/." / "path/" → o próprio path (Bun normaliza "path/." para "path/")
 * - "my-app"       → ./my-app
 */
export function resolveProjectTarget(projectName: string, cwd: string = process.cwd()): ProjectTarget {
  const hasTrailingSlash = projectName.endsWith('/') || projectName.endsWith('\\')
  const normalizedName = hasTrailingSlash ? projectName.slice(0, -1) : projectName
  const isCurrentDir =
    normalizedName === '.' || projectName.endsWith('/.') || projectName.endsWith('\\.') || hasTrailingSlash

  return {
    projectPath: resolve(cwd, normalizedName || '.'),
    isCurrentDir,
    displayName: isCurrentDir ? 'current directory' : projectName,
  }
}

/** Nome válido de pacote npm derivado do nome do diretório. */
export function toPackageName(dirName: string): string {
  const cleaned = dirName
    .normalize('NFD')
    .replace(/\p{M}/gu, '') // "ação" vira "acao", e não "a-o"
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, '-')
    .replace(/^[._-]+/, '')
    .replace(/-+$/, '')
  return cleaned || 'fluxstack-app'
}

/** O que mostrar em "Próximos passos" para entrar na pasta criada. */
export function cdCommand(projectName: string): string {
  return /^[\w./\\:~@-]+$/.test(projectName) ? `cd ${projectName}` : `cd "${projectName}"`
}

// ─── Prompts interativos (compartilhados pelos dois entry points) ────────────

export interface PromptInput {
  projectName?: string | undefined
  mode?: RenderMode | undefined
}

const MODE_CHOICES = [
  {
    title: 'SSR (RSC)',
    description: 'Páginas renderizadas no servidor (React Server Components), com Live onde precisar (padrão)',
    value: 'ssr',
  },
  { title: 'SPA', description: 'Tudo no navegador (mais simples)', value: 'spa' },
]

/**
 * Comportamento do gerador interativo (release 1.22.0):
 *   - sem nome        → pergunta nome (+ modo, se `--mode` não veio)
 *   - com nome, sem modo → pergunta só o modo
 *   - nome + modo     → não pergunta nada
 *   - sem terminal (CI, Docker, agente de IA) → não pergunta: SSR, e o nome é obrigatório
 * Ctrl+C cancela (exit 0). SSR é o padrão.
 */
export async function promptCreateOptions(
  input: PromptInput,
  onCancel: () => never = () => process.exit(0),
): Promise<{ projectName: string; mode: RenderMode }> {
  const hasName = typeof input.projectName === 'string' && input.projectName.trim().length > 0
  if (hasName && input.mode) {
    return { projectName: input.projectName as string, mode: input.mode }
  }

  if (!process.stdin.isTTY) {
    if (!hasName) throw new CreateProjectError('Falta o nome do projeto. Exemplo: bunx create-fluxstack my-app')
    return { projectName: input.projectName as string, mode: input.mode ?? 'ssr' }
  }

  const { default: prompts } = await import('prompts')
  const answers: Record<string, unknown> = await prompts(
    [
      {
        type: hasName ? null : 'text',
        name: 'projectName',
        message: 'Nome do projeto (use "." para a pasta atual):',
        initial: 'my-fluxstack-app',
        validate: (v: string) => (v && v.trim().length > 0 ? true : 'Informe um nome ou "."'),
      },
      {
        type: input.mode ? null : 'select',
        name: 'mode',
        message: 'Modo de renderização:',
        choices: MODE_CHOICES,
        initial: 0,
      },
    ],
    { onCancel },
  )

  const projectName = hasName ? (input.projectName as string) : String(answers.projectName ?? '')
  const mode = input.mode ?? (isRenderMode(answers.mode) ? answers.mode : 'ssr')
  return { projectName, mode }
}

// ─── Geração ─────────────────────────────────────────────────────────────────

export async function createProject(options: CreateProjectOptions): Promise<CreateProjectResult> {
  const reporter = options.reporter ?? silentReporter
  const frameworkRoot = options.frameworkRoot ?? FRAMEWORK_ROOT
  const mode: RenderMode = options.mode ?? 'ssr'
  const target = resolveProjectTarget(options.projectName, options.cwd)
  const { projectPath, isCurrentDir } = target

  if (existsSync(projectPath) && !statSync(projectPath).isDirectory()) {
    throw new CreateProjectError(`${options.projectName} já existe e é um arquivo`)
  }
  const existing = new Set(existsSync(projectPath) ? readdirSync(projectPath) : [])
  if (!isCurrentDir && existing.size > 0) {
    throw new CreateProjectError(
      `A pasta ${options.projectName} já existe e não está vazia. Use outro nome ou, para criar o projeto dentro dela, entre na pasta e use "." como nome.`,
    )
  }
  const replaced = [...FILES_TO_COPY, 'tests', 'CLAUDE.md', '.env'].filter((name) => existing.has(name))
  if (replaced.length > 0) {
    throw new CreateProjectError(
      `A pasta ${projectPath} já tem ${replaced.join(', ')}, que o projeto novo substituiria. Nada foi escrito: use outra pasta.` +
        (isFluxStackProject(projectPath)
          ? '\nPara atualizar um projeto FluxStack: bunx create-fluxstack@latest upgrade'
          : ''),
    )
  }
  if (isCurrentDir && existing.size > 0) {
    const files = readdirSync(projectPath).filter((f) => !f.startsWith('.'))
    if (files.length > 0) {
      reporter.warn(`A pasta atual não está vazia (${files.length} arquivo(s)). O projeto será criado nela.`)
    }
  }

  const packageName = toPackageName(basename(projectPath))
  const frameworkPkg = readJson(join(frameworkRoot, 'package.json'))
  const repoUrl = /https:\/\/[^#]+?(?=\.git$|$)/.exec(repositoryUrl(frameworkPkg))?.[0]
  const liveVersion = dependencyVersion(frameworkPkg, '@fluxstack/live')

  try {
    mkdirSync(projectPath, { recursive: true })
  } catch (error) {
    throw new CreateProjectError(`Não consegui criar a pasta ${projectPath}: ${reasonOf(error)}`)
  }

  reporter.start('Criando os arquivos do projeto...')
  try {
    for (const file of FILES_TO_COPY) {
      const sourcePath = join(frameworkRoot, file)
      if (!existsSync(sourcePath)) continue
      cpSync(sourcePath, join(projectPath, file), {
        recursive: true,
        filter: (src) => !COPY_EXCLUDES.has(basename(src)) && !GENERATED_LIST.test(basename(src)),
      })
    }

    const entry = join(projectPath, 'app', 'server', 'index.ts')
    const database = join(projectPath, 'app', 'server', 'db')
    if (options.db === 'postgres') {
      installPostgresVariant(database)
      connectPostgres(entry)
      connectDatabaseToTests(join(projectPath, 'app', 'server', 'testing.ts'), POSTGRES)
      writeFileSync(join(projectPath, 'docker-compose.dev.yml'), POSTGRES_DEV_COMPOSE)
    } else {
      rmSync(join(database, 'postgres'), { recursive: true, force: true })
      if (options.db === 'sqlite') {
        connectSqlite(entry)
        connectDatabaseToTests(join(projectPath, 'app', 'server', 'testing.ts'), SQLITE)
      } else rmSync(database, { recursive: true, force: true })
    }
    if (options.empty) removeExamples(projectPath, packageName)

    const pluginsDir = join(projectPath, 'plugins')
    mkdirSync(pluginsDir, { recursive: true })
    writeFileSync(join(pluginsDir, 'README.md'), renderPluginsReadme(repoUrl))
    // Um repositório recém-clonado já traz .gitignore e README.md: o README fica, e o .gitignore ganha as nossas linhas,
    // sem as quais o .env iria para o Git.
    const ignored = existing.has('.gitignore') ? readFileSync(join(projectPath, '.gitignore'), 'utf-8') : ''
    writeFileSync(join(projectPath, '.gitignore'), ignored ? `${ignored.trimEnd()}\n\n${GITIGNORE}` : GITIGNORE)

    mkdirSync(join(projectPath, 'tests'), { recursive: true })
    writeFileSync(join(projectPath, 'tests', 'api.test.ts'), EXAMPLE_TEST)
    writeFileSync(join(projectPath, 'tests', 'setup.ts'), options.db === 'postgres' ? POSTGRES_TEST_SETUP : TEST_SETUP)
    if (!existing.has('bunfig.toml')) writeFileSync(join(projectPath, 'bunfig.toml'), BUNFIG)
    if (mode === 'ssr' && !options.empty) writeFileSync(join(projectPath, 'tests', 'blog.test.ts'), ACTION_TEST)

    pointToPackage(projectPath)
    customizePackageJson(join(projectPath, 'package.json'), packageName, options.db, frameworkRoot, {
      template: FLUXSTACK_VERSION,
      ...(options.empty && { empty: true }),
      ...(options.typedLinks !== false && { typedLinks: true }),
    })
    customizeTsconfig(join(projectPath, 'tsconfig.json'), options.home ?? projectPath)
    writeEnvFiles(projectPath, packageName, mode, options.db)
    if (mode === 'spa') setDockerfileToSpa(join(projectPath, 'Dockerfile'))

    if (!existing.has('README.md')) {
      writeFileSync(join(projectPath, 'README.md'), renderReadme(packageName, repoUrl))
    }
    const claudeMd = renderClaudeMd({
      packageName,
      mode,
      db: options.db,
      frameworkVersion: FLUXSTACK_VERSION,
      liveVersion,
      repoUrl,
    })
    writeFileSync(join(projectPath, 'CLAUDE.md'), options.empty ? withoutExampleLinks(claudeMd) : claudeMd)

    reporter.succeed('Arquivos do projeto criados!')
  } catch (error) {
    reporter.fail('Não foi possível criar os arquivos do projeto')
    throw error
  }

  let installed = false
  if (options.install !== false) {
    reporter.start('Instalando as dependências com o Bun...')
    const failure = await runQuiet(['bun', 'install'], projectPath)
    installed = failure === null
    if (failure === null) reporter.succeed('Dependências instaladas!')
    else {
      reporter.fail('Não foi possível instalar as dependências')
      reporter.info(failure)
      reporter.info('Instale depois com: bun install')
    }
  }

  let gitInitialized = false
  const outer = options.git === false ? undefined : await outerRepository(projectPath)
  if (outer) {
    reporter.info(`Já existe um repositório Git em ${outer}: não criei outro dentro dele. O commit é seu.`)
  } else if (options.git !== false) {
    reporter.start('Criando o repositório Git...')
    const failure =
      (await runQuiet(['git', 'init', '--quiet'], projectPath)) ??
      (await runQuiet(['git', 'add', '.'], projectPath)) ??
      (await runQuiet(['git', 'commit', '--quiet', '-m', `feat: ${packageName} criado com o FluxStack`], projectPath))
    gitInitialized = failure === null
    if (failure === null) reporter.succeed('Repositório Git criado!')
    else {
      reporter.fail('Não foi possível fazer o primeiro commit')
      reporter.info(failure)
      reporter.info('Faça depois com: git init && git add . && git commit -m "primeiro commit"')
    }
  }

  return {
    projectPath,
    packageName,
    isCurrentDir: projectPath === resolve(options.cwd ?? process.cwd()),
    mode,
    installed,
    gitInitialized,
  }
}

// ─── Passos de customização ──────────────────────────────────────────────────

const repositoryUrl = ({ repository }: JsonObject): string =>
  isJsonObject(repository) && typeof repository.url === 'string' ? repository.url : ''

export function readJson(path: string): JsonObject {
  if (!existsSync(path)) return {}
  const parsed: unknown = JSON.parse(readFileSync(path, 'utf-8'))
  return isJsonObject(parsed) ? parsed : {}
}

function dependencyVersion(pkg: JsonObject, name: string): string | undefined {
  const deps = pkg.dependencies
  if (!isJsonObject(deps)) return undefined
  const version = deps[name]
  return typeof version === 'string' ? version : undefined
}

/**
 * @param choices em `"fluxstack"`. `template`: a versão do modelo, que o pacote confere ao ligar
 *   (core/cli/template-check.ts) e de que o `upgrade` parte. O resto foi escolhido ao criar. `empty`: para o `upgrade`
 *   não trazer os exemplos de volta. `typedLinks`: liga os links conferidos (core/config/system/build.config.ts); no package.json, e não no
 *   `.env`, para valer também no CI, na imagem e para quem clona o projeto.
 */
function customizePackageJson(
  path: string,
  packageName: string,
  db: ProjectDatabase | undefined,
  frameworkRoot: string,
  choices: { template: string; empty?: boolean; typedLinks?: boolean },
): void {
  if (!existsSync(path)) return
  const pkg = readJson(path)
  pkg.name = packageName
  pkg.description = `${packageName} - FluxStack application`
  pkg.version = '1.0.0'
  // Metadados do pacote create-fluxstack não pertencem ao projeto do usuário
  // (o bin aponta para create-fluxstack.ts, que não é copiado).
  delete pkg.bin
  delete pkg.homepage
  delete pkg.repository
  pkg.fluxstack = choices
  if (isJsonObject(pkg.scripts)) {
    for (const script of Object.keys(pkg.scripts)) {
      if (SCRIPTS_TO_DROP.test(script)) delete pkg.scripts[script]
      else pkg.scripts[script] = String(pkg.scripts[script]).replace('bun run core/cli/index.ts', 'flux')
    }
    pkg.scripts.test = 'bun test'
    if (db === 'postgres') pkg.scripts['db:up'] = 'docker compose -f docker-compose.dev.yml up -d --wait'
  }
  if (isJsonObject(pkg.devDependencies)) {
    for (const name of Object.keys(pkg.devDependencies)) {
      if (DEV_DEPENDENCIES_TO_DROP.test(name)) delete pkg.devDependencies[name]
    }
  }
  // As que só o framework usa chegam com ele. As que não podem ter duas cópias (react, elysia...) são peerDependencies
  // dele, e ficam.
  const framework = readJson(join(frameworkRoot, 'core', 'package.json'))
  const withFramework = Object.keys(isJsonObject(framework.dependencies) ? framework.dependencies : {})
  const dropped = new Set([...withFramework, ...GENERATOR_DEPENDENCIES].filter((name) => name !== PLUGIN_DEPENDENCY))
  const own = (group: unknown) =>
    Object.entries(isJsonObject(group) ? group : {}).filter(([name]) => !dropped.has(name))
  // `~`, e não `^`: uma 1.28 pode pedir outro modelo, e quem o traz é o `upgrade`.
  const dependencies = [...own(pkg.dependencies), [FRAMEWORK_PACKAGE, `~${FLUXSTACK_VERSION}`] as const]
  pkg.dependencies = Object.fromEntries(dependencies.sort(([a], [b]) => (a < b ? -1 : 1)))
  if (pkg.devDependencies) pkg.devDependencies = Object.fromEntries(own(pkg.devDependencies))
  writeFileSync(path, JSON.stringify(pkg, null, 2) + '\n')
}

/**
 * O tsconfig do repo aponta `@fluxstack/live*` para o source do monorepo irmão
 * (`../fluxstack-live/...`), que não existe num projeto novo — lá os pacotes
 * vêm do node_modules. Remove essas linhas preservando os comentários (JSONC).
 */
export function stripMonorepoPaths(tsconfig: string): string {
  return tsconfig
    .split(/\r?\n/)
    .filter((line) => !line.includes('../fluxstack-live/'))
    .join('\n')
    .replace(/,(\s*\n\s*\})/g, '$1')
}

/** No repo o framework é a pasta `core/`; no projeto, o pacote. `@core/...` vale nos dois. */
const PACKAGE_EDITS: Record<string, Edit[]> = {
  'tsconfig.json': [
    // `@/core/client` cairia em `@/*`
    [/^( *)"@\/\*": \["\.\/\*"\]/m, '$1"@/core/*": ["./node_modules/fluxstack/*"],\n$&'],
    [/"\.\/core\/\*"/, '"./node_modules/fluxstack/*"'],
    [/\(core\/build\/route-types\.ts\)/, '(node_modules/fluxstack/build/route-types.ts)'],
  ],
  // Pelo nome do pacote: quem carrega o vite.config.ts é o Vite, que ignora o tsconfig.json.
  'vite.config.ts': [
    [/'\.\/core\//g, "'fluxstack/"],
    // Nos comentários
    [/(?<![\w@/.'])core\/(?=build\/|dev\/)/g, 'node_modules/fluxstack/'],
  ],
  'biome.json': [
    [/^ *"!core\/utils\/version\.ts",\n/m, ''],
    [/, "core\/client\/framework\/\*\*"/, ''],
    [/,\n {4}\{\n {6}"includes": \["core\/server\/\*\*"\],[\s\S]*?\n {4}\}/, ''],
  ],
}

function pointToPackage(projectPath: string): void {
  for (const [file, edits] of Object.entries(PACKAGE_EDITS)) {
    const path = join(projectPath, file)
    if (existsSync(path)) editFile(path, edits, 'o framework como pacote')
  }
  // Os arquivos de config/system só apontam para os do framework. O vite.config.ts importa um deles.
  const config = join(projectPath, 'config')
  const files = existsSync(config) ? readdirSync(config, { recursive: true, encoding: 'utf-8' }) : []
  for (const path of files.filter((file) => file.endsWith('.ts')).map((file) => join(config, file))) {
    const text = readFileSync(path, 'utf-8')
    writeFileSync(
      path,
      text
        .replaceAll("'../../core/", "'fluxstack/")
        .replaceAll(/(?<![\w@/.])core\/config\//g, 'node_modules/fluxstack/config/'),
    )
  }
}

/** Com o framework do pacote ou, até a 1.26, copiado em `core/`. */
function isFluxStackProject(path: string): boolean {
  const { dependencies } = readJson(join(path, 'package.json'))
  return existsSync(join(path, 'core')) || (isJsonObject(dependencies) && FRAMEWORK_PACKAGE in dependencies)
}

/** A raiz do monorepo (um package.json com `workspaces`) em que o projeto está, a partir da pasta dele: `../..`. */
function monorepoRoot(projectPath: string): string | undefined {
  for (let dir = dirname(projectPath); ; dir = dirname(dir)) {
    if (readJson(join(dir, 'package.json')).workspaces) return relative(projectPath, dir).replaceAll('\\', '/')
    if (dirname(dir) === dir) return undefined
  }
}

/**
 * Num monorepo o Bun pode instalar o framework só na `node_modules` da raiz, e `paths` não procura nas pastas de cima,
 * como um import faz: as duas ficam escritas, e vale a que existir.
 */
function customizeTsconfig(path: string, home: string): void {
  if (!existsSync(path)) return
  const root = monorepoRoot(home)
  const tsconfig = stripMonorepoPaths(readFileSync(path, 'utf-8'))
  const inProject = `"./node_modules/${FRAMEWORK_PACKAGE}/*"`
  writeFileSync(
    path,
    root
      ? tsconfig.replaceAll(`[${inProject}]`, `[${inProject}, "${root}/node_modules/${FRAMEWORK_PACKAGE}/*"]`)
      : tsconfig,
  )
}

interface DatabaseWiring {
  label: string
  /** `Sqlite` → `SqliteUserProvider`, `SqliteSessionStore`, `SqliteJobStore`. */
  prefix: string
  /** O que `@server/db` exporta e a entrada usa. */
  imports: string
  /** Comentário e a linha que abre o banco ao ligar. */
  open: string
  /** O que `/api/ready` roda para saber se o banco responde. */
  check: string
  /** Onde ficam as contas nos testes, para o comentário de app/server/testing.ts. */
  tests: string
}

const SQLITE: DatabaseWiring = {
  label: 'SQLite',
  prefix: 'Sqlite',
  imports: 'db',
  open: '// Contas, sessões e tarefas no SQLite: ver app/server/db. O banco abre já, e não no primeiro pedido: uma migração com\n// erro impede o servidor de ligar.\ndb()',
  check: "db().query('SELECT 1').get()",
  tests: 'SQLite, que nos testes fica na memória',
}

const POSTGRES: DatabaseWiring = {
  label: 'Postgres',
  prefix: 'Postgres',
  imports: 'migrate, sql',
  open: '// Contas, sessões e tarefas no Postgres (DATABASE_URL): ver app/server/db. As migrações rodam já: com erro numa delas,\n// ou com o banco fora do ar, o servidor não liga.\nawait migrate()',
  check: 'sql`SELECT 1`',
  tests: 'Postgres dos testes (tests/setup.ts)',
}

/** Liga o banco de app/server/db ao login, à fila de tarefas e ao `/api/ready`. */
function connectDatabase(entry: string, { label, prefix, imports, open, check }: DatabaseWiring): void {
  const source = readFileSync(entry, 'utf-8').replace(/\r\n/g, '\n')
  const wired = source
    .replace(
      /\/\/ Contas e sessões ficam na memória.*\n.*\ninitAuth\(\)\n/,
      () => `${open}\ninitAuth({ provider: new ${prefix}UserProvider(), sessionStore: new ${prefix}SessionStore() })\n`,
    )
    .replace(
      /^import \{ initAuth \} from '@server\/auth'\n/m,
      (line) =>
        `${line}import { ${imports} } from '@server/db'\nimport { ready } from '@server/ready'\nimport { ${prefix}UserProvider } from '@server/db/accounts'\nimport { ${prefix}SessionStore } from '@server/db/sessions'\n`,
    )
    .replace(
      "//   ready.check('banco', () => db().query('SELECT 1').get())",
      () => `ready.check('banco', () => ${check})`,
    )
    .replace(
      '// Tarefas em segundo plano. Na fila só da memória, somem ao reiniciar: ver app/server/background.ts',
      '// Tarefas em segundo plano: ver app/server/background.ts',
    )
  const expected = [`new ${prefix}UserProvider()`, "'@server/db/accounts'", "\nready.check('banco'"]
  if (!expected.every((line) => wired.includes(line))) {
    throw new CreateProjectError(`Não foi possível ligar o ${label} em app/server/index.ts`)
  }
  writeFileSync(entry, wired)

  // Na entrada, um script que criasse uma tarefa usaria a fila da memória, e ela sumiria com ele.
  const background = join(dirname(entry), 'background.ts')
  const queue = readFileSync(background, 'utf-8').replace(/\r\n/g, '\n')
  const linked = queue.replace(
    /\/\/ A fila fica na memória.*\n\/\/ .*\n/,
    () =>
      `import { ${prefix}JobStore } from '@server/db/jobs'\nimport { jobs } from '@core/server/jobs'\n\n// A fila fica no ${label}. Ligada aqui, e não na entrada: um script que cria uma tarefa também passa por aqui.\njobs.use(new ${prefix}JobStore())\n\n`,
  )
  if (linked === queue) throw new CreateProjectError(`Não foi possível ligar a fila do ${label} em ${background}`)
  writeFileSync(background, linked)
}

const connectSqlite = (entry: string) => connectDatabase(entry, SQLITE)
const connectPostgres = (entry: string) => connectDatabase(entry, POSTGRES)

/** No repositório a variante do Postgres mora em `db/postgres`; no projeto, ela é o `db`. */
function installPostgresVariant(database: string): void {
  const variant = `${database}-postgres`
  renameSync(join(database, 'postgres'), variant)
  rmSync(database, { recursive: true, force: true })
  renameSync(variant, database)
  const index = join(database, 'index.ts')
  const source = readFileSync(index, 'utf-8')
  const moved = source.replace("'app/server/db/postgres/migrations'", "'app/server/db/migrations'")
  if (moved === source) throw new CreateProjectError('Não foi possível ajustar a pasta de migrações em app/server/db')
  writeFileSync(index, moved)
}

/** O usuário, a senha e o banco do `docker-compose.dev.yml`: só para a máquina de quem desenvolve. */
const DEV_DATABASE_URL = 'postgres://fluxstack:fluxstack@localhost:5432/app'

const POSTGRES_DEV_COMPOSE = `# Postgres para desenvolver: bun run db:up (ou docker compose -f docker-compose.dev.yml up -d --wait)
# O endereço dele já está no .env (DATABASE_URL). Os dados ficam no volume: \`docker compose -f docker-compose.dev.yml
# down -v\` apaga tudo. Em produção, use o Postgres da sua plataforma e ponha o endereço dele em DATABASE_URL.
services:
  postgres:
    image: postgres:16-alpine
    environment:
      POSTGRES_USER: fluxstack
      POSTGRES_PASSWORD: fluxstack
      POSTGRES_DB: app
    ports:
      # Só nesta máquina. Porta ocupada? POSTGRES_PORT=5433 bun run db:up, e a mesma porta em DATABASE_URL
      - "127.0.0.1:\${POSTGRES_PORT:-5432}:5432"
    volumes:
      - postgres:/var/lib/postgresql/data
    healthcheck:
      test: ["CMD-SHELL", "pg_isready -U fluxstack -d app"]
      interval: 2s
      timeout: 5s
      retries: 30

volumes:
  postgres:
`

/** `runAction` cria a conta na tabela `users`: uma tabela do app que aponta para ela aceita a gravação da ação. */
function connectDatabaseToTests(file: string, { label, prefix, tests }: DatabaseWiring): void {
  const source = readFileSync(file, 'utf-8').replace(/\r\n/g, '\n')
  const wired = source
    .replace('/** Contas e sessões na memória, a não ser que', `/** Contas e sessões no ${tests}, a não ser que`)
    .replace(
      'return initAuth().authManager',
      `return initAuth({ provider: new ${prefix}UserProvider(), sessionStore: new ${prefix}SessionStore() }).authManager`,
    )
    .replace(
      /^import \{ ACTION_GUARD, actionGuard \} from '\.\/auth\/action'\n/m,
      (line) =>
        `${line}import { ${prefix}UserProvider } from './db/accounts'\nimport { ${prefix}SessionStore } from './db/sessions'\n`,
    )
  if (!["'./db/accounts'", `new ${prefix}UserProvider()`, `no ${tests}`].every((text) => wired.includes(text))) {
    throw new CreateProjectError(`Não foi possível ligar o ${label} em app/server/testing.ts`)
  }
  writeFileSync(file, wired)
}

function setEnvVar(env: string, key: string, value: string, comment?: string): string {
  const re = new RegExp(`^${key}=.*$`, 'm')
  if (re.test(env)) return env.replace(re, `${key}=${value}`)
  return `${env.replace(/\s*$/, '')}\n${comment ? `\n${comment}\n` : ''}${key}=${value}\n`
}

function writeEnvFiles(projectPath: string, packageName: string, mode: RenderMode, db?: ProjectDatabase): void {
  const envExamplePath = join(projectPath, '.env.example')
  if (!existsSync(envExamplePath)) return

  const rscValue = mode === 'ssr' ? 'true' : 'false'
  const rscComment = '# Render mode (escolhido na criação): true = RSC/SSR, false = SPA'

  let example = readFileSync(envExamplePath, 'utf-8')
  example = setEnvVar(example, 'APP_NAME', packageName)
  example = setEnvVar(example, 'VITE_APP_NAME', packageName)
  example = setEnvVar(example, 'RSC_ENABLED', rscValue, rscComment)
  if (db === 'postgres') {
    example = setEnvVar(
      example,
      'DATABASE_URL',
      DEV_DATABASE_URL,
      '# Postgres de contas, sessões e tarefas. Este é o do docker-compose.dev.yml (bun run db:up); em produção, o da plataforma.\n# O dist/docker-compose.yml do build sobe o dele: defina POSTGRES_PASSWORD (openssl rand -hex 24)',
    )
  }
  writeFileSync(envExamplePath, example)

  let env = example.replace(/^NODE_ENV=production$/m, 'NODE_ENV=development')
  env = setEnvVar(env, 'NODE_ENV', 'development')
  writeFileSync(join(projectPath, '.env'), env)
}

/** O `.env`, que diz ao build que o projeto é SPA, não vai para o Git nem para a imagem. */
function setDockerfileToSpa(path: string): void {
  if (!existsSync(path)) return
  writeFileSync(path, readFileSync(path, 'utf-8').replace(/^ARG RSC_ENABLED=true/m, 'ARG RSC_ENABLED=false'))
}

const reasonOf = (error: unknown) => (error instanceof Error ? error.message : String(error))

/** Roda sem mostrar a saída. Devolve `null`, ou o motivo da falha. */
async function runQuiet(cmd: string[], cwd: string): Promise<string | null> {
  try {
    const proc = Bun.spawn(cmd, { cwd, stdin: 'ignore', stdout: 'ignore', stderr: 'pipe' })
    const [stderr, code] = await Promise.all([new Response(proc.stderr).text(), proc.exited])
    if (code === 0) return null
    return stderr.trim().split('\n').slice(0, 12).join('\n') || `${cmd.join(' ')} saiu com código ${code}`
  } catch (error) {
    return reasonOf(error)
  }
}

/**
 * O repositório em que a pasta do projeto já está, se ele não a ignora. Um segundo dentro dele viraria, no commit do
 * de fora, um link sem conteúdo: quem o clonasse receberia a pasta vazia.
 */
async function outerRepository(cwd: string): Promise<string | undefined> {
  const git = async (...args: string[]) => {
    try {
      const proc = Bun.spawn(['git', ...args], { cwd, stdin: 'ignore', stdout: 'pipe', stderr: 'ignore' })
      const [stdout, code] = await Promise.all([new Response(proc.stdout).text(), proc.exited])
      return code === 0 ? stdout.trim() : undefined
    } catch {
      return undefined
    }
  }
  if (!(await git('rev-parse', '--show-prefix')) || (await git('check-ignore', '.')) !== undefined) return undefined
  return git('rev-parse', '--show-toplevel')
}

// ─── Templates de texto ──────────────────────────────────────────────────────

const LIVE_SPECS_URL = 'https://github.com/FluxStackCore/fluxstack-live/tree/main/specs'

function specsUrl(repoUrl: string | undefined, file = ''): string | undefined {
  return repoUrl ? `${repoUrl.replace(/\/+$/, '')}/blob/main/specs/${file}` : undefined
}

/** Os guias (`LLMD/`) não são copiados para o projeto: ele os alcança por link. */
function guideUrl(repoUrl: string | undefined, file: string): string | undefined {
  return repoUrl ? `${repoUrl.replace(/\/+$/, '')}/blob/main/LLMD/${file}` : undefined
}

const DATABASE_ROWS: Record<ProjectDatabase | 'memory', string> = {
  sqlite:
    '| Banco SQLite: tabelas, contas, sessões e tarefas | `app/server/db/` — arquivo em `data/app.sqlite` (`SQLITE_FILE`); `db()` de `@server/db`. Tabela nova ou mudança: um `.sql` novo em `app/server/db/migrations/`, aplicado ao ligar; nunca edite um já aplicado |',
  postgres:
    '| Banco Postgres: tabelas, contas, sessões e tarefas | `app/server/db/` — endereço em `DATABASE_URL`; para desenvolver, `bun run db:up` liga o do `docker-compose.dev.yml`. Consultas com `` await sql`SELECT ...` `` de `@server/db` (valores sempre interpolados no template, nunca concatenados; `BIGINT` volta como texto). `bun test` usa o banco `app_test`, criado vazio a cada execução, e precisa do Postgres no ar. Tabela nova ou mudança: um `.sql` novo em `app/server/db/migrations/`, aplicado ao ligar; nunca edite um já aplicado |',
  memory:
    '| Contas e sessões | na memória, somem ao reiniciar; para guardar, `initAuth({ provider, sessionStore })` em `app/server/index.ts` |',
}

export interface ClaudeMdInput {
  packageName: string
  mode: RenderMode
  db?: ProjectDatabase | undefined
  frameworkVersion: string
  liveVersion?: string | undefined
  repoUrl?: string | undefined
}

/** CLAUDE.md curto e correto para o projeto novo (substitui o do repo, defasado). */
export function renderClaudeMd(input: ClaudeMdInput): string {
  const fluxSpecs = specsUrl(input.repoUrl, 'README.md')
  const guides = guideUrl(input.repoUrl, 'INDEX.md')
  // Sem o número da correção: com ele, o upgrade de 1.27.0 para 1.27.1 teria um arquivo a mudar
  const line = input.frameworkVersion.split('.').slice(0, 2).join('.')
  const modeLine =
    input.mode === 'ssr'
      ? 'RSC/SSR (`RSC_ENABLED=true`, padrão) — páginas são React Server Components.'
      : 'SPA (`RSC_ENABLED=false`) — Vite + React Router, sem render no servidor. As rotas ficam em `app/client/src/App.tsx`; o que se diz abaixo de `pages/`, SEO, idiomas, `currentUser()` e Server Actions só vale com `RSC_ENABLED=true`.'

  return `# ${input.packageName} — contexto para IAs

Projeto criado com FluxStack ${line}. Modo de renderização: ${modeLine}

Guias, tutorial e demonstrações: https://fluxstack.marcosbrendon.com

## Stack
- **Runtime:** Bun (>= 1.4)
- **Backend:** Elysia (HTTP + WebSocket), Swagger em \`/swagger\`
- **Frontend:** React 19 + Vite + Tailwind CSS 4; RSC via \`@vitejs/plugin-rsc\`
- **Type safety:** Eden Treaty (tipos do server inferidos no client)
- **Realtime:** Live Components (\`@fluxstack/live${input.liveVersion ? ` ${input.liveVersion}` : ''}\`) — SSE, HTTP ou WebSocket

## Comandos
\`\`\`bash
bun run dev            # full-stack em http://localhost:3000
bun run dev:backend    # só backend
bun run dev:frontend   # só frontend (Vite); só no modo SPA
bun run build          # build de produção (dist/); falha com erro de tipo
bun run start          # roda o build (NODE_ENV=production)
bun test               # testes (tests/), no Bun: bun:sqlite e os demais módulos dele funcionam
bunx tsc --noEmit      # type check
bun run make:live Nome # cria um Live Component: classe no servidor e tela${
    input.db ? '\nbun run cli make:admin ana@exemplo.com # dá o papel admin à conta, ou a cria' : ''
  }
\`\`\`

## Onde fica cada coisa
| O quê | Onde |
|---|---|
| Páginas (roteamento por arquivo, RSC) | \`app/client/src/pages/\` — \`index.tsx\` → \`/\`, \`sobre.tsx\` → \`/sobre\`, \`[slug].tsx\` → \`/:slug\`, \`(grupo)/x.tsx\` → \`/x\` |
| Cabeçalho, rodapé, atributos do \`<html>\` | \`app/client/src/pages/_layout.tsx\` (\`export const document\`) e \`components/SiteHeader.tsx\`; não edite \`framework/\` para isso |
| Telas especiais por pasta | \`_layout.tsx\`, \`_loading.tsx\`, \`_error.tsx\` (client), \`_not-found.tsx\`; \`notFound()\`/\`redirect()\` em \`framework/control-flow\` |
| Título e SEO da página | \`export const metadata: Metadata = { title, description, canonical, openGraph, robots }\`, ou função dos params; tipo em \`framework/routes\`. O que é do site todo (\`title: { template: '%s | Site', default }\`, \`openGraph\`, \`icons\`, \`manifest\`, \`themeColor\`) vai na \`metadata\` de \`pages/_layout.tsx\`. \`/sitemap.xml\` e \`/robots.txt\` são automáticos; defina \`APP_URL\` |
| Site em vários idiomas | \`app/client/src/messages/index.ts\` com \`createI18n\` de \`framework/i18n\`: \`/sobre\` e \`/en/sobre\`, \`getT('grupo')('chave')\`, links com \`href('/sobre')\`; tela client recebe \`t.texts\` por prop e usa \`createT\`. Exemplo no topo de \`@core/client/framework/i18n.tsx\` |
| Página para quem está logado | \`export const cache = false\` e \`currentUser()\`/\`pageRequest()\` de \`@server/page\`; sem a linha, a página é igual para todos e \`currentUser()\` lança |
| Parte de cada pessoa numa página guardada | \`const Cart = personal('cart', async (props) => ...)\` de \`framework/personal\`, usada como \`<Cart fallback={<a href="/carrinho">Carrinho</a>} />\`: só ali dentro \`currentUser()\` e \`pageRequest()\` funcionam; a página continua igual para todos e em cache. Props só de dados simples; o \`fallback\` é o que aparece sem JavaScript |
| Cache de página | \`export const cache = { tags: ['posts'] }\` (ou \`{ revalidate: 60 }\`): a cópia serve a todos, inclusive a quem está logado; ao gravar o dado, \`await revalidateTag('posts')\` de \`@server/cache\`. Um Live Component ouve a mesma tag com \`onRevalidate\`. Exemplo em \`pages/blog/\` |
| Imagens | \`import capa from './capa.jpg?image'\` e \`<Image src={capa} alt="..." />\`, de \`framework/Image\`; \`bun add -d sharp\` para gerar tamanhos menores no build |
| Scripts de terceiros (analytics, chat) | \`<Script src>\` ou \`<Script id>{codigo}</Script>\` de \`framework/Script\`; um \`<script>\` com código só roda na primeira visita |
| Server Actions | arquivo \`actions.ts\` com \`'use server'\` ao lado da página; exemplos em \`pages/blog/\` e \`pages/entrar/\` |
| Links e endereço | \`RscLink\` (\`replace\`, \`scroll={false}\`) de \`framework/RscLink\`; em tela client, \`usePathname()\`, \`useParams()\`, \`useSearchParams()\`, \`useNavigating()\` e \`useLinkStatus()\` de \`framework/address\`, \`navigate()\` de \`framework/navigation\`. Link para página que não existe é erro de tipo; o que só se conhece ao rodar: \`endereco as Href\`, de \`@core/utils/href\` |
| Redirecionar, levar ao login, cabeçalhos | \`app/server/proxy.ts\` com \`defineProxy\` de \`@core/server/proxy\`, e \`.use(proxy)\` em \`app/server/index.ts\`. Não é a permissão: ela se confere na página, na Server Action, na rota e no Live Component |
| Infra de RSC (entries, rotas, navegação) | \`@core/client/framework/\`, do framework; \`app/client/src/framework/\` só aponta para lá, menos \`LivePage.tsx\` e \`LiveShell.tsx\`, que são seus |
| Componentes client de Live | \`app/client/src/live/\` (\`'use client'\`, usam \`Live.use()\`) |
| Live Components (server) | \`app/server/live/\` — salas tipadas em \`app/server/live/rooms/\` |
| Rotas REST (Elysia) | \`app/server/routes/\`; entrada do server em \`app/server/index.ts\` |
| Trabalho em segundo plano | \`after()\` (depois da resposta; uma queda perde) e \`defineJob()\` (fila, novas tentativas, \`every: '0 3 * * *'\`) de \`@server/background\`. Cada tarefa num arquivo de \`app/server/jobs/\`, exportado no \`index.ts\` |
| Publicar | \`Dockerfile\` na raiz monta a partir do Git; o de \`dist/\`, a partir do build. Volumes em \`/app/data\` e \`/app/uploads\`. O guia por plataforma está no topo do primeiro |
| Saber se pode receber visitas | \`/api/ready\`: registre com \`ready.check(nome, fn)\` de \`@server/ready\` o que o site não pode ficar sem. \`/api/health\` só diz que o processo está vivo |
| Acompanhar em produção | \`/api/metrics\` (Prometheus) e \`/api/jobs\` com \`MONITORING_TOKEN\`; \`LOG_FORMAT=json\`; \`onError()\` de \`@core/server/monitoring\` manda os erros a um serviço |
| Auth (Guard + Provider) | \`app/server/auth/\` |
| "Esqueci a senha" e confirmar e-mail | \`app/server/auth/mail.ts\`: escreva o \`mailer\` e defina \`APP_URL\`; em dev o link sai no terminal. Funções em \`@server/auth/action\`: \`requestPasswordReset\`, \`resetPassword\`, \`requestEmailVerification\`, \`verifyEmail\`, \`changeOwnPassword\`, \`checkPassword\`. Cadastro fechado: \`AUTH_REGISTRATION=closed\`; exemplo em \`pages/entrar/\` |
${DATABASE_ROWS[input.db ?? 'memory']}
| Configuração do framework | muda pelo \`.env\` (variáveis no \`.env.example\`); os campos e os padrões vêm no pacote (\`node_modules/fluxstack/config/system/\`), e os arquivos de \`config/system/\` só apontam para lá. Leia com \`import { serverConfig } from '@config'\` |
| Configuração do projeto | \`config/<nome>.config.ts\` com \`defineConfig\` de \`@core/config/define\`, exportada em \`config/index.ts\`. Os textos de \`/swagger\` ficam em \`config/system/swagger.config.ts\` |
| Framework | pacote \`fluxstack\`, em \`node_modules/fluxstack/\`: leia à vontade, não edite (a próxima instalação desfaz). \`@core/...\` aponta para lá. Para mudar o que ele faz: plugin, opção (\`.env\`, \`initAuth()\`, \`.with()\` dos plugins), \`_layout.tsx\`/\`_error.tsx\`; em último caso, \`bun patch fluxstack\`, que guarda a mudança em \`patches/\` e vale só para a versão em que foi feita |
| Plugins locais | \`plugins/\` — registre com \`framework.use()\` em \`app/server/index.ts\` (não há auto-discovery) |

\`App.tsx\`/\`main.tsx\` (React Router) só valem no modo SPA; com RSC ligado as rotas vêm de \`pages/\`.

## Servidor e navegador
- Página é server component: lê dados direto (\`@server/...\`). Hook, evento ou \`Live.use()\` pedem um arquivo que comece com \`'use client'\`.
- Client component não importa valor de \`app/server/\`, \`config/\` nem de \`bun:*\`/\`node:*\`: o build recusa. Use \`import type\`, props, a API ou uma Server Action. Exceção: Live Components.

## Server Actions
Num teste: \`runAction(acao, { user: { email }, args: [...] })\`, de \`@server/testing\` (exemplo em \`tests/blog.test.ts\`).
\`\`\`ts
'use server'
import { parseInput, t } from '@server/action'      // também: actionRequest() (cookies, IP)
import { currentUser } from '@server/auth/action'
import { revalidateTag } from '@server/cache'

export async function rename(_state: { error?: string }, form: FormData) {
  if (!(await currentUser())) return { error: 'Entre na sua conta.' }
  const input = parseInput(t.Object({ name: t.String({ minLength: 1, error: 'Informe o nome.' }) }), form)
  if (!input.ok) return { error: input.errors.name ?? 'Dados inválidos.' }
  // ...grava input.data.name...
  await revalidateTag('profile')                    // a tela já volta atualizada
  return {}
}
// client: const [state, action] = useActionState(rename, {}); <form action={action}>
\`\`\`
- **Toda ação é um endpoint público**: login, permissão e validação ficam DENTRO dela.
- Um arquivo \`'use server'\` publica tudo que exporta. \`.bind()\` e campos escondidos vão legíveis no HTML.

## Live Components
\`\`\`ts
// app/server/live/Counter.ts
export class Counter extends LiveComponent<{ count: number }> {
  static componentName = 'Counter'
  static defaultState = { count: 0 }
  static publicActions = ['increment'] as const // só o que está aqui pode ser chamado pelo client
  static updatableFields = [] as const // campos que o client grava ($field, $set, initialState): nenhum
  increment() { this.state.count++ }
}
// client: const counter = Live.use(Counter); counter.$state.count; counter.increment()
\`\`\`
- Quem entrou no site está em \`this.$auth.session\` (\`id\`, \`name\`, \`roles\`); proteja com \`static auth = { required: true }\` ou \`{ roles: ['admin'] }\`.
  Mudou papel, nome ou senha de alguém? \`await accountChanged(userId)\` (\`@server/auth/live\`) atualiza as telas abertas.
- \`this.state\` sincroniza com o client; \`this.$private\` nunca sai do server; \`this.$auth\` é read-only.
- Só métodos listados em \`publicActions\` podem ser chamados pelo client, e ele só grava os campos de \`updatableFields\`. Sem a lista, não grava nenhum.
  \`static mountFields = ['username'] as const\` aceita um campo só no \`initialState\` do \`Live.use\`.
- Lista cujos itens têm \`id\` único: reatribua (\`this.state.items = [...this.state.items, item]\`) e só o item que mudou vai para o navegador.
- \`static stateVersion = 2\`: suba o número quando um campo do estado mudar de tipo ou de sentido; as telas abertas recomeçam do \`defaultState\`.
- \`await liveState(Componente)\`, de \`@server/page\`: o primeiro HTML da página traz o estado atual de um componente \`singleton\`.
- Teste sem navegador: \`testLive({ components: [Counter] })\`, de \`@fluxstack/live/client/testing\`, liga um servidor de verdade na memória (\`live.connect()\`, \`client.mount(Counter)\`, \`await counter.call('increment')\`).

## Transporte do Live
- \`VITE_LIVE_TRANSPORT\` (client), lido em \`@core/client/framework/liveTransport.ts\`:
  - \`sse\` (padrão): SSE, e cai para HTTP puro se não conectar. Serve para a maioria dos apps.
  - \`websocket\`: latência mínima (jogos, cursor ao vivo, muitas actions/s); cai para SSE e depois HTTP.
  - \`http\`: só long-polling + POST.
- Server: \`LIVE_SSE_ENABLED\` (\`/api/live/sse\`) e \`LIVE_HTTP_ENABLED\` (\`/api/live/http\`), ambos padrão \`true\`.
  WebSocket sempre ativo em \`/api/live/ws\`.

## Segurança (já configurada)
- Nenhum segredo é obrigatório para ligar em produção. Defina \`LIVE_STATE_SECRET\` (\`openssl rand -hex 32\`): sem ele, o estado guardado das telas Live abertas se perde a cada deploy.
- \`DevAuthProvider\` (tokens de demo) nunca é registrado em produção; em dev, \`DEV_AUTH_ENABLED=false\` desliga.
- CSRF (double-submit) via \`@fluxstack/plugin-csrf-protection\`. Atrás de um proxy seu, com HTTPS, use \`TRUST_PROXY=true\`.

## Atualizar o FluxStack
- **Correção** (só muda o terceiro número): \`bun update fluxstack\`. Nenhum arquivo do projeto muda, além do \`package.json\` e do \`bun.lock\`.
- **Versão nova** (muda o segundo número): ela pode mudar também o modelo (\`app/\`, \`config/\`, \`vite.config.ts\`), e quem junta isso ao seu código é o \`upgrade\`. Com tudo commitado:
\`\`\`bash
bun run cli upgrade --dry-run    # mostra o que mudaria; não escreve nada
bun run cli upgrade              # atualiza num branch novo e roda tipos, testes e build
\`\`\`
- \`"fluxstack": { "template" }\` no \`package.json\` é a versão desse modelo: não mude à mão. Se ela e a do pacote não combinam, \`dev\` e \`build\` param e dizem o comando.
- Conflito: resolva, \`git add\` e rode o \`--continue\` que ele mostra.
- O \`.env\` não muda: leia as variáveis novas e as mudanças que pedem atenção, que ele lista.
- \`dev\` e \`build\` avisam, uma vez por dia, de falha de segurança conhecida nas dependências. Só nome e versão do que veio do npm público saem da máquina; \`SECURITY_CHECK=false\` desliga.

## Documentação
${
  guides
    ? `- Tutorial, do zero ao deploy: ${guideUrl(input.repoUrl, 'guides/tutorial.md')}
- Guias por assunto (páginas, cache, Server Actions, banco, tarefas, publicação): ${guides}
`
    : ''
}- Live Components (API completa, transportes, auth): ${LIVE_SPECS_URL}${fluxSpecs ? `\n- Framework FluxStack (backend, RSC, plugins): ${fluxSpecs}` : ''}
`
}

export function renderReadme(packageName: string, repoUrl?: string): string {
  const fluxSpecs = specsUrl(repoUrl, 'README.md')
  return `# ${packageName}

⚡ **FluxStack Application** - Modern full-stack TypeScript framework. Guides, tutorial and live demos:
[English](https://fluxstack.marcosbrendon.com/en) · [português](https://fluxstack.marcosbrendon.com)

## 🚀 Getting Started

\`\`\`bash
bun run dev      # development (http://localhost:3000)
bun run build    # production build
bun run start    # start production server
bun test         # tests
docker build -t ${packageName} .   # production image; the guide is linked in the Dockerfile
\`\`\`

With server-rendered pages (the default), every file in \`app/client/src/pages/\` is a route. In a SPA project
(\`RSC_ENABLED=false\`) the routes are in \`app/client/src/App.tsx\`.

## 📁 Project Structure

\`\`\`
${packageName}/
├── app/
│   ├── client/src/pages/  # File-based routes (server-rendered pages)
│   ├── client/src/live/   # Client components for Live Components
│   ├── server/            # Elysia API, auth, Live Components (server/live)
│   └── shared/            # Shared types
├── config/                # Declarative configuration (reads .env)
├── plugins/               # Your local plugins
└── package.json
\`\`\`

The framework is the \`fluxstack\` package, in \`node_modules\`: \`bun update fluxstack\` brings its fixes, and
\`bun run cli upgrade\` takes the project to a new version. To change what it does, use a plugin or an option; as a
last resort, \`bun patch fluxstack\`, which holds the package at that version until you redo the change.

## 🔥 Features

- **⚡ Bun Runtime** + **Elysia** backend
- **🔒 Full Type Safety** - Eden Treaty + TypeScript
- **🎨 React 19 + RSC** - server-rendered pages, Tailwind CSS v4
- **🔄 Live Components** - server-side state synced over SSE, HTTP or WebSocket
- **📋 Auto Documentation** - Swagger UI at \`/swagger\`
- **🔌 Plugin System** - explicit \`framework.use()\` registration

## 🔌 Plugins

Plugins are registered **explicitly** via \`framework.use()\` in
\`app/server/index.ts\` — there is no auto-discovery. See \`plugins/README.md\`.

\`\`\`typescript
import { csrfProtectionPlugin } from "@fluxstack/plugin-csrf-protection"

framework.use(csrfProtectionPlugin)
\`\`\`

## 🔐 Production

Serve the site over HTTPS: the login cookie is \`Secure\` in production, and browsers drop it on plain
HTTP. Set \`LIVE_STATE_SECRET\` in \`.env\` (\`openssl rand -hex 32\`) so that open Live Components keep
their state across a deploy.

## 📖 Learn More

- **AI assistants**: \`CLAUDE.md\` has a concise, up-to-date project map
${
  repoUrl
    ? `- **Tutorial**: ${guideUrl(repoUrl, 'guides/tutorial.md')}
- **Guides**: ${guideUrl(repoUrl, 'INDEX.md')}
`
    : ''
}- **Live Components**: ${LIVE_SPECS_URL}${fluxSpecs ? `\n- **FluxStack specs**: ${fluxSpecs}` : ''}${repoUrl ? `\n- **FluxStack repository**: ${repoUrl}` : ''}

---

Built with ❤️ using FluxStack
`
}

export function renderPluginsReadme(repoUrl?: string): string {
  const pluginSpec = specsUrl(repoUrl, '03-plugin-system.md')
  return `# Plugins

This folder is where your **custom project-local plugins** live.
External npm plugins (e.g. \`@fluxstack/plugin-csrf-protection\`) are
installed via \`bun add\` and imported from \`node_modules\` instead.

## ⚡ How plugins are loaded

FluxStack uses **explicit static registration**. Every plugin must be
imported and passed to \`framework.use()\` in \`app/server/index.ts\`:

\`\`\`typescript
// app/server/index.ts
import { FluxStackFramework } from "@core/server"
import { myPlugin } from "../../plugins/my-plugin"

const framework = new FluxStackFramework()
  // ...the plugins already there
  .use(myPlugin)
\`\`\`

There is **no auto-discovery**. A plugin file sitting in this folder
is not loaded unless something explicitly imports and registers it.
This keeps dev and production builds identical and makes the list of
enabled plugins auditable in one file.

## 🛠️ CLI scaffolding

\`\`\`bash
bun run cli make:plugin my-plugin                    # basic
bun run cli make:plugin my-plugin --template full    # server + client
bun run cli make:plugin my-plugin --template server  # server only
\`\`\`

The generator does not edit \`app/server/index.ts\` — import and \`.use()\`
the new plugin yourself.

## 🔌 Writing a plugin

A plugin is a **plain object** implementing \`Plugin\` from \`@fluxstack/plugin-kit\`
(the class-based form is deprecated):

\`\`\`typescript
// plugins/my-plugin/index.ts
import type { Plugin, PluginContext, RequestContext, ErrorContext } from "@fluxstack/plugin-kit"

export const myPlugin: Plugin = {
  name: 'my-plugin',
  version: '1.0.0',

  // Once during framework.start(): init resources, mount routes via ctx.app, etc.
  setup: async (ctx: PluginContext) => {
    ctx.logger.info('[my-plugin] initialized')
  },

  // Before routing. Set ctx.handled = true + ctx.response to short-circuit.
  onBeforeRoute: async (ctx: RequestContext) => {
    if (ctx.path.startsWith('/api/protected') && !ctx.headers['authorization']) {
      ctx.handled = true
      ctx.response = new Response('Unauthorized', { status: 401 })
    }
  },

  onError: async (ctx: ErrorContext) => {
    console.error('[my-plugin] handler failed:', ctx.error.message)
  },
}

export default myPlugin
\`\`\`

## 💡 Common hook choices

| You want to... | Use this hook |
|---|---|
| Initialize shared state / mount routes | \`setup\` |
| Intercept incoming requests | \`onRequest\` or \`onBeforeRoute\` |
| Inspect or transform responses | \`onBeforeResponse\` or \`onResponse\` |
| Validate requests (auth, CSRF, etc.) | \`onRequestValidation\` |
| Handle uncaught handler errors | \`onError\` |
| Run code at server startup | \`onServerStart\` |
${pluginSpec ? `\nFull hook reference: ${pluginSpec}\n` : ''}`
}

const BUNFIG = `[test]
preload = ["./tests/setup.ts"]
`

const TEST_SETUP = `// Roda antes dos testes (bunfig.toml). O banco deles é novo e fica na memória, e os envios, numa pasta temporária.
import { afterAll } from 'bun:test'
import { removeTestUploads } from '@core/utils/test-uploads'

afterAll(removeTestUploads)
`

const POSTGRES_TEST_SETUP = `// Roda antes dos testes (bunfig.toml). O banco deles é o de DATABASE_URL com _test no nome (app_test), criado vazio a cada
// execução: nunca o do desenvolvimento. Precisa do Postgres no ar (bun run db:up). Os envios vão para uma pasta temporária.
import { afterAll } from 'bun:test'
import { prepareTestDatabase } from '@core/testing/postgres'
import { removeTestUploads } from '@core/utils/test-uploads'

// Antes de qualquer import do app: é aqui que DATABASE_URL passa a apontar para o banco dos testes.
await prepareTestDatabase()
const { migrate } = await import('@server/db')
await migrate()

afterAll(removeTestUploads)
`

const EXAMPLE_TEST = `import { expect, it } from 'bun:test'
import { appInstance } from '@server/app'

it('a API responde', async () => {
  const response = await appInstance.handle(new Request('http://localhost/api/health'))
  expect(response.status).toBe(200)
  expect(await response.json()).toMatchObject({ status: 'ok' })
})
`

/** Num arquivo só dele: some junto com o blog de exemplo. */
const ACTION_TEST = `// Server Action do blog de exemplo (app/client/src/pages/blog). Apagou o blog? Apague também este arquivo.
import { expect, it } from 'bun:test'
import { addComment } from '@client/src/pages/blog/actions'
import { getComments } from '@client/src/pages/blog/comments'
import { runAction } from '@server/testing'

const comment = (text: string) => {
  const form = new FormData()
  form.set('slug', 'hello-world')
  form.set('text', text)
  return form
}

it('comentar pede login', async () => {
  const { value } = await runAction(addComment, { args: [{}, comment('Oi')] })
  expect(value).toMatchObject({ needsLogin: true, text: 'Oi' })
})

it('o comentário sai com o nome de quem entrou', async () => {
  const user = { name: 'Ana', email: 'ana@exemplo.com' }
  expect(await runAction(addComment, { user, args: [{}, comment('Belo post')] })).toEqual({ value: {} })
  expect((await getComments('hello-world')).at(-1)).toMatchObject({ author: 'Ana', text: 'Belo post' })
})
`

export const GITIGNORE = `# Dependencies
node_modules/
.pnp
.pnp.js

# Production builds
dist/
/build
/out/

# Environment variables: every .env file may hold secrets (.env.production included). Only the example goes to Git.
.env
.env.*
!.env.example

# Logs
logs/
*.log
npm-debug.log*
yarn-debug.log*
yarn-error.log*
.pnpm-debug.log*

# Runtime data
pids
*.pid
*.seed
*.pid.lock

# Coverage
coverage/
*.lcov
.nyc_output

# TypeScript cache
*.tsbuildinfo

# Caches
.npm
.cache
.vite

# Generated by FluxStack (dev/build)
.fluxstack/
app/server/live/auto-generated-components.ts
app/client/.live-stubs/

# Temporary folders
tmp/
temp/

# Editor directories and files
.vscode/*
!.vscode/extensions.json
.idea
*.suo
*.sw?

# OS generated files
.DS_Store
Thumbs.db

# FluxStack specific
uploads/
public/uploads/
/data/

# Bun
bun.lockb
`

// ─── Compat: API antiga baseada em classe ────────────────────────────────────

/** @deprecated use `createProject()` — mantido para quem importava a classe. */
export class ProjectCreator {
  constructor(private readonly options: CreateProjectOptions) {}

  create(): Promise<CreateProjectResult> {
    return createProject(this.options)
  }
}
