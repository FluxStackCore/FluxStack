import { afterAll, describe, expect, it } from 'vitest'
import { execFileSync, spawnSync } from 'child_process'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'fs'
import { builtinModules } from 'module'
import { tmpdir } from 'os'
import { join, relative } from 'path'
import ts from 'typescript'
import {
  createProject,
  GITIGNORE,
  CreateProjectError,
  renderClaudeMd,
  resolveProjectTarget,
  stripMonorepoPaths,
  toPackageName,
} from '@core/templates/create-project'
import { FLUXSTACK_VERSION } from '@core/utils/version'

const tmpRoot = mkdtempSync(join(tmpdir(), 'fluxstack-create-'))
afterAll(() => rmSync(tmpRoot, { recursive: true, force: true }))

describe('.gitignore do projeto', () => {
  // O lint também lê este arquivo: o que escapar vai para o Git e enche o `bun run lint` de erros.
  it.each([
    'dist/index.js',
    'app/client/dist/client/assets/index.js',
    'app/client/.live-stubs/LiveCounter.js',
    '.fluxstack/live-components.ts',
    '.fluxstack/live-rooms.ts',
    '.fluxstack/index.ts',
    'app/server/live/auto-generated-components.ts',
  ])('ignora %s, gerado pelo dev ou pelo build', (path) => {
    const repo = mkdtempSync(join(tmpRoot, 'git-'))
    execFileSync('git', ['init', '-q'], { cwd: repo })
    writeFileSync(join(repo, '.gitignore'), GITIGNORE)
    expect(() => execFileSync('git', ['check-ignore', '-q', path], { cwd: repo })).not.toThrow()
  })

  // Os guias de publicação mandam pôr os segredos em `.env.production`.
  it.each(['.env', '.env.production', '.env.staging', '.env.local'])(
    '%s, que tem segredo, não vai para o Git',
    (path) => {
      const repo = mkdtempSync(join(tmpRoot, 'git-'))
      execFileSync('git', ['init', '-q'], { cwd: repo })
      writeFileSync(join(repo, '.gitignore'), GITIGNORE)
      expect(() => execFileSync('git', ['check-ignore', '-q', path], { cwd: repo })).not.toThrow()
    },
  )

  it('.env.example vai para o Git', () => {
    const repo = mkdtempSync(join(tmpRoot, 'git-'))
    execFileSync('git', ['init', '-q'], { cwd: repo })
    writeFileSync(join(repo, '.gitignore'), GITIGNORE)
    expect(() => execFileSync('git', ['check-ignore', '-q', '.env.example'], { cwd: repo })).toThrow()
  })
})

describe('create-project helpers', () => {
  it('resolveProjectTarget reconhece "." e caminhos terminados em barra', () => {
    expect(resolveProjectTarget('.', '/base').isCurrentDir).toBe(true)
    expect(resolveProjectTarget('app/', '/base').isCurrentDir).toBe(true)
    expect(resolveProjectTarget('app/.', '/base').isCurrentDir).toBe(true)
    expect(resolveProjectTarget('my-app', '/base').isCurrentDir).toBe(false)
  })

  it('toPackageName gera nome npm válido', () => {
    expect(toPackageName('My App!')).toBe('my-app')
    expect(toPackageName('___')).toBe('fluxstack-app')
    expect(toPackageName('Meu projeto ação')).toBe('meu-projeto-acao')
  })

  it('stripMonorepoPaths remove aliases para ../fluxstack-live sem deixar vírgula sobrando', () => {
    const input = `{\n  "paths": {\n    "@/*": ["./*"],\n    "@fluxstack/live": ["../fluxstack-live/packages/core/src/index.ts"]\n  }\n}`
    const out = stripMonorepoPaths(input)
    expect(out).not.toContain('fluxstack-live')
    expect(JSON.parse(out)).toEqual({ paths: { '@/*': ['./*'] } })
  })

  it('renderClaudeMd cita pastas e variáveis de transporte atuais', () => {
    const md = renderClaudeMd({ packageName: 'x', mode: 'ssr', frameworkVersion: '9.9.9' })
    for (const needle of [
      'app/client/src/pages',
      'app/server/live',
      'LIVE_SSE_ENABLED',
      'VITE_LIVE_TRANSPORT',
      'fluxstack-live',
    ]) {
      expect(md).toContain(needle)
    }
    expect(md).not.toContain('LLMD')
  })

  // Os guias ficam no repositório do framework: o projeto os alcança por link (FluxStackCore/FluxStack#132).
  it('renderClaudeMd aponta para o tutorial e para o índice dos guias', () => {
    const repoUrl = 'https://github.com/FluxStackCore/FluxStack'
    const md = renderClaudeMd({ packageName: 'x', mode: 'ssr', frameworkVersion: '9.9.9', repoUrl })
    expect(md).toContain(`${repoUrl}/blob/main/LLMD/guides/tutorial.md`)
    expect(md).toContain(`${repoUrl}/blob/main/LLMD/INDEX.md`)
  })
})

describe('createProject', () => {
  it('gera projeto sem docs defasadas, com CLAUDE.md novo e segredos vazios', async () => {
    const result = await createProject({
      projectName: 'app-teste',
      cwd: tmpRoot,
      mode: 'spa',
      install: false,
      git: false,
    })
    const dir = result.projectPath

    expect(result.packageName).toBe('app-teste')
    for (const f of [
      'app',
      'config',
      'package.json',
      'tsconfig.json',
      'vite.config.ts',
      '.env',
      '.env.example',
      'CLAUDE.md',
      'README.md',
      'plugins/README.md',
      'tests/api.test.ts',
      'Dockerfile',
      '.dockerignore',
    ]) {
      expect(existsSync(join(dir, f)), f).toBe(true)
    }
    expect(existsSync(join(dir, 'LLMD'))).toBe(false)
    expect(existsSync(join(dir, 'tests/blog.test.ts'))).toBe(false) // Server Action só existe com páginas no servidor
    expect(existsSync(join(dir, 'node_modules'))).toBe(false)

    const claude = readFileSync(join(dir, 'CLAUDE.md'), 'utf-8')
    expect(claude).toContain('# app-teste')
    expect(claude).toContain('RSC_ENABLED=false')
    expect(claude).not.toContain('v1.19')
    for (const name of ['updatableFields', 'mountFields', 'stateVersion', 'liveState', 'testLive', '`id` único']) {
      expect(claude).toContain(name)
    }

    const envExample = readFileSync(join(dir, '.env.example'), 'utf-8')
    // Nenhum segredo vem com um valor que pareça pronto para usar.
    expect(envExample).toMatch(/^LIVE_STATE_SECRET=$/m)
    expect(envExample).toMatch(/^MONITORING_TOKEN=$/m)
    expect(envExample).toMatch(/^RSC_ENABLED=false$/m)
    // O .env não vai para a imagem: quem diz a ela que é SPA é o Dockerfile
    expect(readFileSync(join(dir, 'Dockerfile'), 'utf-8')).toMatch(/^ARG RSC_ENABLED=false\r?$/m)
    expect(envExample).toMatch(/^APP_NAME=app-teste$/m) // o que GET /api mostra
    expect(readFileSync(join(dir, '.env'), 'utf-8')).toMatch(/^NODE_ENV=development$/m)

    const pkg = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf-8'))
    // No package.json, para valer também no CI e na imagem, que não têm o .env (#141).
    expect(pkg.fluxstack).toEqual({ template: FLUXSTACK_VERSION, typedLinks: true })
    expect(pkg.name).toBe('app-teste')
    expect(pkg.version).toBe('1.0.0')
    expect(pkg.bin).toBeUndefined()
    // Nenhum script aponta para um arquivo que o projeto não tem
    for (const [name, script] of Object.entries<string>(pkg.scripts)) {
      for (const file of script.match(/\S+\.(ts|json)\b/g) ?? []) {
        expect(existsSync(join(dir, file)), `${name}: ${file}`).toBe(true)
      }
      expect(script, name).not.toContain('playwright')
    }

    // Os testes do projeto rodam no Bun: com o Vitest, `bun:sqlite` não abre
    expect(pkg.scripts.test).toBe('bun test')
    expect(Object.keys(pkg.devDependencies).filter((name) => /vitest|jsdom|playwright/.test(name))).toEqual([])
    const imports = readdirSync(dir, { recursive: true, encoding: 'utf-8' })
      .filter((file) => /\.tsx?$/.test(file))
      .filter((file) => readFileSync(join(dir, file), 'utf-8').includes("from 'vitest"))
    expect(imports).toEqual([])

    expect(readFileSync(join(dir, 'tsconfig.json'), 'utf-8')).not.toContain('../fluxstack-live')

    // Os guias ficam no repositório do framework: o projeto só pode citá-los por link.
    const cited = readdirSync(dir, { recursive: true, encoding: 'utf-8' })
      .filter((file) => /\.(tsx?|json|md|example)$/.test(file))
      .flatMap(
        (file) => readFileSync(join(dir, file), 'utf-8').match(/(?<![\w/-])(LLMD|specs|\.ai-notes)\/[\w./-]+/g) ?? [],
      )
    expect(cited).toEqual([])

    // DevAuthProvider continua protegido por shouldEnableDevAuth no projeto gerado
    const serverIndex = readFileSync(join(dir, 'app/server/index.ts'), 'utf-8')
    expect(serverIndex).toMatch(/if \(shouldEnableDevAuth\(\)\) \{\s*registerAuthProvider\(new DevAuthProvider\(\)\)/)
  }, 60_000)

  // Uma correção do framework chega com `bun update fluxstack`, sem mexer em nenhum arquivo do projeto (#116).
  it('nasce sem a pasta core/: o framework vem do pacote fluxstack, e tudo aponta para ele', async () => {
    const { projectPath: dir } = await createProject({
      projectName: 'app-pacote',
      cwd: tmpRoot,
      install: false,
      git: false,
    })
    const read = (file: string) => readFileSync(join(dir, file), 'utf-8')
    expect(existsSync(join(dir, 'core'))).toBe(false)

    const pkg = JSON.parse(read('package.json'))
    // `~`: a 1.28 pode pedir outro modelo, e `bun update` não pode trazê-la sozinha.
    expect(pkg.dependencies.fluxstack).toBe(`~${FLUXSTACK_VERSION}`)
    const framework = JSON.parse(readFileSync('core/package.json', 'utf-8'))
    // As versões, quem compara é framework-package.test.ts.
    expect(Object.keys(pkg.dependencies)).toEqual(expect.arrayContaining(Object.keys(framework.peerDependencies)))
    // O que só o framework usa chega com ele; o plugin-kit também é de quem escreve um plugin.
    const declared = Object.keys({ ...pkg.dependencies, ...pkg.devDependencies })
    const repeated = Object.keys(framework.dependencies).filter((name) => declared.includes(name))
    expect(repeated).toEqual(['@fluxstack/plugin-kit'])

    expect(pkg.scripts).toMatchObject({
      dev: 'flux dev',
      build: 'cross-env NODE_ENV=production flux build',
      start: 'cross-env NODE_ENV=production flux start',
      cli: 'flux',
      'make:live': 'flux make:live',
    })
    expect(Object.keys(framework.bin)).toEqual(['flux'])
    expect(Object.keys(pkg.scripts).filter((name) => /^(create|sync-version|check:.*)$/.test(name))).toEqual([])

    const tsconfig = read('tsconfig.json')
    expect(tsconfig).toContain('"@core/*": ["./node_modules/fluxstack/*"]')
    expect(tsconfig).toContain('"@/core/*": ["./node_modules/fluxstack/*"]')
    expect(read('vite.config.ts')).toContain("from 'fluxstack/build/vite-plugins'")
    expect(read('config/system/server.config.ts')).toContain("export * from 'fluxstack/config/system/server.config'")
    expect(read('biome.json')).not.toContain('core/')
    expect(JSON.parse(read('biome.json')).overrides).toHaveLength(3)

    const files = readdirSync(dir, { recursive: true, encoding: 'utf-8' }).filter((file) =>
      /\.(tsx?|json|md|css|example)$|^(Dockerfile|\.dockerignore|\.gitignore)$/.test(file),
    )
    const code = files.filter((file) => /\.tsx?$/.test(file)).map(read)
    // Nenhum import de uma biblioteca que o projeto não declara
    const undeclared = code
      .flatMap((text) => ts.preProcessFile(text).importedFiles)
      .map(({ fileName }) => /^(?:@[\w-]+\/)?[^/]+/.exec(fileName)?.[0] ?? '')
      .filter((name) => !name.startsWith('.'))
      .filter(
        (name) =>
          !/^(bun|node:.+|bun:.+|virtual:.+|(@|@(server|client|core|config|app|shared|plugins))(\/.*)?)$/.test(name),
      )
      .filter((name) => !declared.includes(name) && !builtinModules.includes(name))
    expect([...new Set(undeclared)]).toEqual([])
    // O framework de app/client vai para o pacote noutra etapa; até lá, os comentários dele citam core/.
    const citing = files
      .filter((file) => !file.replaceAll('\\', '/').startsWith('app/client/src/framework/'))
      .flatMap((file) =>
        read(file)
          .split('\n')
          .filter((line) => /(?<![\w/@.-])core\//.test(line) && !line.includes('liveMonorepoRoot'))
          .map((line) => `${file}: ${line.trim()}`),
      )
    expect(citing).toEqual([])
  })

  it('num monorepo, o tsconfig.json acha o framework também na node_modules da raiz, e não fixa onde estão os tipos', async () => {
    const root = join(tmpRoot, 'com-workspaces')
    mkdirSync(join(root, 'apps'), { recursive: true })
    writeFileSync(join(root, 'package.json'), JSON.stringify({ workspaces: ['apps/*'] }))
    const options = { mode: 'ssr', install: false, git: false } as const
    const { projectPath } = await createProject({ projectName: 'loja', cwd: join(root, 'apps'), ...options })
    const tsconfig = readFileSync(join(projectPath, 'tsconfig.json'), 'utf-8')
    const both = '["./node_modules/fluxstack/*", "../../node_modules/fluxstack/*"]'
    expect(tsconfig).toContain(`"@core/*": ${both}`)
    expect(tsconfig).toContain(`"@/core/*": ${both}`)
    // Sem `typeRoots`, o TypeScript procura @types/node também nas pastas de cima
    expect(tsconfig).not.toContain('typeRoots')

    // O `upgrade` gera o modelo numa pasta temporária, para comparar com o projeto
    const { projectPath: copy } = await createProject({
      projectName: 'copia',
      cwd: tmpRoot,
      home: projectPath,
      ...options,
    })
    expect(readFileSync(join(copy, 'tsconfig.json'), 'utf-8')).toBe(tsconfig)
  })

  // `bunx shadcn add button` grava onde o Tailwind lê e mantém o 'use client' (FluxStackCore/FluxStack#160).
  it('traz o components.json do shadcn/ui apontando para pastas do projeto', async () => {
    const { projectPath: dir } = await createProject({
      projectName: 'app-shadcn',
      cwd: tmpRoot,
      install: false,
      git: false,
    })
    const shadcn: { rsc: boolean; tailwind: { css: string }; aliases: Record<string, string> } = JSON.parse(
      readFileSync(join(dir, 'components.json'), 'utf-8'),
    )
    expect(shadcn.rsc).toBe(true)
    expect(existsSync(join(dir, shadcn.tailwind.css))).toBe(true)
    expect(Object.values(shadcn.aliases).filter((alias) => !alias.startsWith('@client/src/'))).toEqual([])
    // A raiz do Vite, que é o que o Tailwind lê, é a pasta do apelido.
    expect(readFileSync(join(dir, 'vite.config.ts'), 'utf-8')).toContain("root: resolve(rootDir, 'app/client')")
    expect(readFileSync(join(dir, 'tsconfig.json'), 'utf-8')).toContain('"@client/*": ["./app/client/*"]')
    for (const folder of ['components', 'lib', 'hooks']) {
      expect(existsSync(join(dir, 'app/client/src', folder)), folder).toBe(true)
    }
  })

  it('--db sqlite liga o banco; sem a opção, o projeto não leva os arquivos dele', async () => {
    const options = { cwd: tmpRoot, install: false, git: false }
    const { projectPath: plain } = await createProject({ ...options, projectName: 'sem-banco' })
    const { projectPath: stored } = await createProject({ ...options, projectName: 'com-banco', db: 'sqlite' })
    const entry = (dir: string) => readFileSync(join(dir, 'app/server/index.ts'), 'utf-8')

    expect(existsSync(join(plain, 'app/server/db'))).toBe(false)
    expect(entry(plain)).toMatch(/^initAuth\(\)$/m)
    // O banco abre ao ligar: uma migração com erro não pode esperar o primeiro pedido para aparecer.
    expect(entry(stored)).toContain(
      'db()\ninitAuth({ provider: new SqliteUserProvider(), sessionStore: new SqliteSessionStore() })\n',
    )
    // Na entrada, a fila de um script seria a da memória, e a tarefa dele sumiria.
    expect(readFileSync(join(stored, 'app/server/background.ts'), 'utf-8')).toMatch(
      /^jobs\.use\(new SqliteJobStore\(\)\)$/m,
    )
    expect(entry(stored)).toContain("import { db } from '@server/db'\n")
    // `runAction` cria a conta na tabela `users`: sem isso, uma tabela que aponta para ela recusa o que a ação grava.
    const testing = (dir: string) => readFileSync(join(dir, 'app/server/testing.ts'), 'utf-8')
    expect(testing(stored)).toContain(
      'initAuth({ provider: new SqliteUserProvider(), sessionStore: new SqliteSessionStore() }).authManager',
    )
    expect(testing(stored)).toContain("import { SqliteUserProvider } from './db/accounts'\n")
    expect(testing(plain)).toContain('return initAuth().authManager')
    expect(testing(plain)).not.toMatch(/sqlite/i)
    // Os envios feitos nos testes somem no fim deles.
    expect(readFileSync(join(plain, 'bunfig.toml'), 'utf-8')).toContain('preload = ["./tests/setup.ts"]')
    expect(readFileSync(join(plain, 'tests/setup.ts'), 'utf-8')).toContain('afterAll(removeTestUploads)')
    expect(entry(stored)).not.toMatch(/^initAuth\(\)$|na memória/m)
    expect(existsSync(join(stored, 'app/server/db/migrations/0001_contas_sessoes_tarefas.sql'))).toBe(true)
    expect(existsSync(join(stored, 'app/server/db/postgres'))).toBe(false)
    expect(entry(stored)).toMatch(/^ready\.check\('banco', \(\) => db\(\)/m)
    expect(entry(stored)).toMatch(/^import \{ ready \} from '@server\/ready'$/m)
    expect(entry(plain)).toMatch(/^\/\/ {3}ready\.check\('banco'/m)
    expect(readFileSync(join(stored, 'CLAUDE.md'), 'utf-8')).toContain('app/server/db/')
    expect(readFileSync(join(plain, 'CLAUDE.md'), 'utf-8')).not.toContain('app/server/db/')
  }, 60_000)

  it('--db postgres leva a variante do Postgres como app/server/db, com o banco de desenvolvimento', async () => {
    const options = { cwd: tmpRoot, install: false, git: false }
    const { projectPath: dir } = await createProject({ ...options, projectName: 'com-postgres', db: 'postgres' })
    const { projectPath: sqlite } = await createProject({ ...options, projectName: 'com-sqlite', db: 'sqlite' })
    const read = (file: string, from = dir) => readFileSync(join(from, file), 'utf-8')
    const files = (from: string) =>
      readdirSync(join(from, 'app/server/db'), { recursive: true, encoding: 'utf-8' })
        .map((file) => file.replaceAll('\\', '/'))
        .sort()

    // As duas variantes ocupam os mesmos arquivos: o resto do projeto não sabe qual é.
    expect(files(dir)).toEqual(files(sqlite))
    expect(files(dir)).toContain('migrations/0001_contas_sessoes_tarefas.sql')
    expect(read('app/server/db/index.ts')).toContain("from 'bun'")
    expect(read('app/server/db/index.ts')).toContain("const MIGRATIONS_DIR = 'app/server/db/migrations'")
    expect(read('app/server/db/migrations/0001_contas_sessoes_tarefas.sql')).toContain('BIGINT')
    expect(read('app/server/db/index.ts', sqlite)).toContain("from 'bun:sqlite'")

    const entry = read('app/server/index.ts')
    // As migrações rodam ao ligar: sem o banco, o servidor não pode ligar e atender pela metade.
    expect(entry).toContain(
      'await migrate()\ninitAuth({ provider: new PostgresUserProvider(), sessionStore: new PostgresSessionStore() })\n',
    )
    // Na entrada, a fila de um script seria a da memória, e a tarefa dele sumiria.
    expect(read('app/server/background.ts')).toMatch(/^jobs\.use\(new PostgresJobStore\(\)\)$/m)
    expect(entry).toContain("import { migrate, sql } from '@server/db'\n")
    expect(entry).toMatch(/^ready\.check\('banco', \(\) => sql`SELECT 1`\)$/m)
    expect(entry).not.toMatch(/^initAuth\(\)$|na memória|Sqlite|db\(\)/m)

    for (const file of ['.env', '.env.example']) {
      expect(read(file)).toMatch(/^DATABASE_URL=postgres:\/\/fluxstack:fluxstack@localhost:5432\/app$/m)
    }
    // Os testes criam as contas no Postgres dos testes, e não na memória nem no banco do desenvolvimento.
    expect(read('app/server/testing.ts')).toContain(
      'initAuth({ provider: new PostgresUserProvider(), sessionStore: new PostgresSessionStore() }).authManager',
    )
    expect(read('app/server/testing.ts')).toContain("import { PostgresUserProvider } from './db/accounts'\n")
    expect(read('tests/setup.ts')).toMatch(
      /await prepareTestDatabase\(\)\nconst \{ migrate \} = await import\('@server\/db'\)/,
    )
    expect(read('tests/setup.ts')).toContain('afterAll(removeTestUploads)')
    expect(read('tests/setup.ts', sqlite)).not.toContain('prepareTestDatabase')
    expect(read('docker-compose.dev.yml')).toContain('POSTGRES_USER: fluxstack')
    expect(read('docker-compose.dev.yml')).toContain('POSTGRES_PORT:-5432}:5432"')
    expect(JSON.parse(read('package.json')).scripts['db:up']).toContain('docker-compose.dev.yml')
    expect(read('CLAUDE.md')).toContain('Banco Postgres')
    expect(existsSync(join(sqlite, 'docker-compose.dev.yml'))).toBe(false)
    expect(read('.env', sqlite)).not.toContain('DATABASE_URL')
    expect(JSON.parse(read('package.json', sqlite)).scripts['db:up']).toBeUndefined()
  }, 60_000)

  it('as listas que o dev gera na pasta de quem cria a partir do repositório não vão para o projeto', async () => {
    const framework = mkdtempSync(join(tmpRoot, 'repositorio-'))
    const generated = ['app/server/live/auto-generated-components.ts', '.fluxstack/live-components.ts']
    const kept = ['app/server/live/LiveCounter.ts']
    for (const file of [...generated, ...kept]) {
      mkdirSync(join(framework, file, '..'), { recursive: true })
      writeFileSync(join(framework, file), 'export {}\n')
    }
    writeFileSync(join(framework, 'package.json'), '{ "name": "create-fluxstack", "version": "1.0.0" }')
    const { projectPath: dir } = await createProject({
      projectName: 'sem-as-listas',
      cwd: tmpRoot,
      frameworkRoot: framework,
      install: false,
      git: false,
    })
    expect(kept.filter((file) => !existsSync(join(dir, file)))).toEqual([])
    expect(generated.filter((file) => existsSync(join(dir, file)))).toEqual([])
  })

  // Exemplo novo no modelo? Ele aparece aqui: ponha-o na lista de core/templates/empty-project.ts (#127).
  it.each(['ssr', 'spa'] as const)('--empty (%s) não leva exemplo nenhum, nem quem os cite', async (mode) => {
    const { projectPath: dir } = await createProject({
      projectName: `vazio-${mode}`,
      cwd: tmpRoot,
      mode,
      db: 'sqlite',
      empty: true,
      install: false,
      git: false,
    })
    const files = (folder: string) =>
      readdirSync(join(dir, folder), { recursive: true, withFileTypes: true })
        .filter((entry) => entry.isFile())
        .map((entry) => relative(join(dir, folder), join(entry.parentPath, entry.name)).replaceAll('\\', '/'))
        .sort()

    expect(files('app/client/src').filter((file) => !file.startsWith('framework/'))).toEqual([
      'App.tsx',
      'assets/fluxstack.svg',
      'components/DefaultErrorFallback.tsx',
      'components/ErrorBoundary.tsx',
      'components/LiveErrorBoundary.tsx',
      'components/SiteHeader.tsx',
      'hooks/useSessionUser.ts',
      'index.css',
      'lib/eden-api.ts',
      'lib/login-cookie.ts',
      'main.tsx',
      'pages/_layout.tsx',
      'pages/index.tsx',
      'vite-env.d.ts',
    ])
    expect(files('app/server').filter((file) => !/^(auth|cache|db)\//.test(file))).toEqual([
      'action.ts',
      'app.ts',
      'background.ts',
      'index.ts',
      'jobs/index.ts',
      'live/.gitkeep',
      'page.ts',
      'ready.ts',
      'routes/auth.routes.ts',
      'routes/index.ts',
      'routes/monitoring.routes.ts',
      'testing.ts',
    ])
    expect(files('app/shared')).toEqual(['login-cookie.ts'])
    expect(files('tests')).toEqual(['api.test.ts', 'setup.ts'])

    const read = (file: string) => readFileSync(join(dir, file), 'utf-8')
    expect(read('config/system/swagger.config.ts')).not.toMatch(/'(Users|Rooms)'/)
    expect(read('app/client/src/components/SiteHeader.tsx')).not.toContain('entrar')
    expect(read('CLAUDE.md')).not.toMatch(/exemplos? em|pages\/(blog|entrar)|blog\.test/i)
    // O `upgrade` cria a base e a versão nova do mesmo jeito.
    expect(JSON.parse(read('package.json')).fluxstack).toEqual({
      template: FLUXSTACK_VERSION,
      empty: true,
      typedLinks: true,
    })
  })

  it.each([
    ['create-fluxstack.ts', []],
    ['core/cli/index.ts', ['create']],
  ])(
    '%s sem terminal: cria com SSR; sem nome ou com modo errado, diz o que faltou e sai com 1',
    (script, command) => {
      const run = (...args: string[]) => {
        const flags = ['--no-install', '--no-git']
        const { status, stdout, stderr } = spawnSync(
          'bun',
          [join(process.cwd(), script), ...command, ...args, ...flags],
          {
            cwd: tmpRoot,
            encoding: 'utf-8',
          },
        )
        return { status, output: stdout + stderr }
      }
      const name = `sem-terminal-${command.length}`
      expect(run(name).status).toBe(0)
      expect(readFileSync(join(tmpRoot, name, '.env'), 'utf-8')).toMatch(/^RSC_ENABLED=true$/m)

      expect(run(`${name}-vazio`, '--empty', '--mode', 'ssr').status).toBe(0)
      expect(existsSync(join(tmpRoot, `${name}-vazio`, 'app/client/src/pages/blog'))).toBe(false)

      expect(run()).toMatchObject({ status: 1, output: expect.stringContaining('nome do projeto') })
      expect(run('outro', '--mode', 'errado')).toMatchObject({ status: 1, output: expect.stringContaining('--mode') })
      expect(run('outro', '--db', 'oracle')).toMatchObject({ status: 1, output: expect.stringContaining('--db') })
      expect(existsSync(join(tmpRoot, 'outro'))).toBe(false)
      expect(run(name).status).toBe(1) // já existe
    },
    60_000,
  )

  // O gerador roda no Bun; o Vitest, no Node.
  const create = (cwd: string, ...args: string[]) =>
    spawnSync('bun', [join(process.cwd(), 'create-fluxstack.ts'), ...args, '--no-install'], {
      cwd,
      encoding: 'utf-8',
      env: {
        ...process.env,
        GIT_AUTHOR_NAME: 'x',
        GIT_AUTHOR_EMAIL: 'x@x',
        GIT_COMMITTER_NAME: 'x',
        GIT_COMMITTER_EMAIL: 'x@x',
      },
    })

  it.each(['.', '../ocupada/'])('"%s" numa pasta com arquivos do projeto: recusa e não toca em nada', (name) => {
    const dir = join(tmpRoot, 'ocupada')
    mkdirSync(dir, { recursive: true })
    writeFileSync(join(dir, '.env'), 'SEGREDO=1\n')
    writeFileSync(join(dir, 'package.json'), '{}')
    const { status, stdout } = create(dir, name, '--no-git')
    expect(status).toBe(1)
    expect(stdout).toContain('já tem package.json, .env')
    expect(readFileSync(join(dir, '.env'), 'utf-8')).toBe('SEGREDO=1\n')
    expect(readdirSync(dir).sort()).toEqual(['.env', 'package.json'])
  })

  it('num repositório recém-clonado, o README fica e o .env não vai para o Git', () => {
    const dir = join(tmpRoot, 'clonado')
    mkdirSync(dir)
    execFileSync('git', ['init', '-q'], { cwd: dir })
    writeFileSync(join(dir, 'README.md'), 'meu\n')
    writeFileSync(join(dir, '.gitignore'), 'meu-segredo.txt')
    expect(create(dir, '.').status).toBe(0)
    expect(readFileSync(join(dir, 'README.md'), 'utf-8')).toBe('meu\n')
    const ignored = execFileSync('git', ['check-ignore', '.env', 'meu-segredo.txt'], { cwd: dir, encoding: 'utf-8' })
    expect(ignored.trim().split('\n')).toEqual(['.env', 'meu-segredo.txt'])
  }, 60_000)

  it('dentro de outro repositório não cria um segundo, e o nome com espaço vai entre aspas', () => {
    const outer = join(tmpRoot, 'monorepo')
    mkdirSync(outer)
    execFileSync('git', ['init', '-q'], { cwd: outer })
    const { status, stdout } = create(outer, 'minha loja')
    expect(status).toBe(0)
    expect(stdout).toContain('cd "minha loja"')
    expect(existsSync(join(outer, 'minha loja/.git'))).toBe(false)
  }, 60_000)

  it('aceita uma pasta que já existe e está vazia; com um arquivo dentro, recusa e não toca nele', () => {
    const empty = join(tmpRoot, 'pasta-vazia')
    mkdirSync(empty)
    const created = create(tmpRoot, 'pasta-vazia', '--no-git')
    expect(created.stdout).not.toContain('já existe')
    expect(created.status).toBe(0)
    expect(readFileSync(join(empty, 'package.json'), 'utf-8')).toContain('"name": "pasta-vazia"')

    const used = join(tmpRoot, 'pasta-com-arquivo')
    mkdirSync(used)
    writeFileSync(join(used, '.nota'), 'minha')
    const refused = create(tmpRoot, 'pasta-com-arquivo', '--no-git')
    expect(refused.status).toBe(1)
    expect(refused.stdout).toContain('A pasta pasta-com-arquivo já existe e não está vazia')
    expect(readdirSync(used)).toEqual(['.nota'])

    writeFileSync(join(tmpRoot, 'nome-de-arquivo'), '')
    const file = create(tmpRoot, 'nome-de-arquivo', '--no-git')
    expect(file.status).toBe(1)
    expect(file.stdout).toContain('nome-de-arquivo já existe e é um arquivo')
  }, 60_000)

  it('recusa diretório existente', async () => {
    await expect(
      createProject({ projectName: 'app-teste', cwd: tmpRoot, install: false, git: false }),
    ).rejects.toBeInstanceOf(CreateProjectError)
  })
})
