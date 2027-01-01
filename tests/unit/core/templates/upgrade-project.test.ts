import { execFileSync } from 'child_process'
import { createHash } from 'crypto'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { basename, dirname, join } from 'path'
import { afterAll, describe, expect, it, vi } from 'vitest'
import { writeLiveFiles, writeServerEntry } from '@core/build/live-files'
import { continueUpgrade, upgradeProject, type UpgradeOptions } from '@core/templates/upgrade-project'
import { attentionNotes } from '@core/templates/upgrade-notes'
import { compareVersions } from '@core/utils/version-compare'

const tmpRoot = mkdtempSync(join(tmpdir(), 'fluxstack-upgrade-test-'))
afterAll(() => rmSync(tmpRoot, { recursive: true, force: true, maxRetries: 5 }))

type Files = Record<string, string>
const lines = (...changed: string[]) => ['um', 'dois', 'três', 'quatro', 'cinco', 'seis', ...changed].join('\n') + '\n'

const OLD: Files = {
  '.gitignore': 'node_modules/\n.env\n',
  '.env.example': 'PORT=3000\nRSC_ENABLED=true\n',
  'package.json': JSON.stringify({ name: 'loja', dependencies: { react: '^19.2.0' } }),
  'core/utils/version.ts': `export const FLUXSTACK_VERSION = '1.23.2'\n`,
  'core/server.ts': lines(),
  'core/saiu.ts': lines('sai'),
  'config/app.ts': lines(),
  'app/demo.tsx': lines('demo'),
  'app/tela.tsx': lines(),
}
const NEXT: Files = {
  ...OLD,
  '.env.example': 'PORT=3000\nRSC_ENABLED=true\nNOVA=1\n',
  'package.json': JSON.stringify({ name: 'loja', dependencies: { react: '^19.3.1' } }),
  'core/utils/version.ts': `export const FLUXSTACK_VERSION = '1.24.0'\n`,
  'core/server.ts': lines('novo'),
  'core/novo.ts': 'novo\n',
  'config/app.ts': `novo topo\n${lines()}`,
  'app/demo.tsx': lines('demo nova'),
  'app/client/src/pages/preco.tsx': 'página\n',
}
delete NEXT['core/saiu.ts']

function write(dir: string, files: Files): void {
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, path)), { recursive: true })
    writeFileSync(join(dir, path), content)
  }
}
const read = (dir: string, path: string) => readFileSync(join(dir, path), 'utf-8').replaceAll('\r\n', '\n')
const git = (cwd: string, ...args: string[]) =>
  execFileSync('git', args, { cwd, encoding: 'utf-8', stdio: 'pipe' }).trim()

function commitAll(dir: string): void {
  git(dir, 'add', '-A')
  git(dir, '-c', 'user.name=x', '-c', 'user.email=x@x', 'commit', '-qm', 'x')
}

let count = 0
/** Projeto da 1.23.2 com as mudanças do dono. */
function project(changes: Files = {}, removed: string[] = [], at = ''): string {
  const root = join(tmpRoot, `loja-${++count}`)
  const dir = join(root, at)
  write(dir, { ...OLD, '.env': 'SEGREDO=1\n', ...changes })
  for (const path of removed) rmSync(join(dir, path))
  git(root, 'init', '-q', '-b', 'main')
  git(root, 'config', 'user.name', 'Dona')
  git(root, 'config', 'user.email', 'dona@exemplo.com')
  commitAll(root)
  return dir
}

function upgrade(projectPath: string, extra: Partial<UpgradeOptions> = {}) {
  const output: string[] = []
  const options: UpgradeOptions = {
    projectPath,
    checks: false,
    targetVersion: '1.24.0',
    changelog: '',
    createOld: ({ path }) => write(path, OLD),
    createNew: ({ path }) => write(path, NEXT),
    log: (line) => output.push(line),
    ...extra,
  }
  return { options, output, run: () => upgradeProject(options) }
}

/** Tudo o que há na pasta, .git incluído. */
function fingerprint(dir: string): string {
  const hash = createHash('sha256')
  for (const file of readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name))
    .sort()) {
    hash.update(file).update(readFileSync(file))
  }
  return hash.digest('hex')
}

// Cada caso são dezenas de comandos do Git, lentos no Windows.
describe('upgradeProject', { timeout: 120_000 }, () => {
  it.each([
    [{ empty: true }, true],
    [undefined, false],
  ])('projeto com fluxstack: %j compara com os modelos do mesmo tipo (#127)', async (fluxstack, empty) => {
    const pkg = { name: 'loja', dependencies: { react: '^19.2.0' }, ...(fluxstack && { fluxstack }) }
    const asked: boolean[] = []
    const { run } = upgrade(project({ 'package.json': JSON.stringify(pkg) }), {
      dryRun: true,
      createOld: (request) => (asked.push(request.empty), write(request.path, OLD)),
      createNew: (request) => (asked.push(request.empty), write(request.path, NEXT)),
    })
    expect(await run()).toBe('planned')
    expect(asked).toEqual([empty, empty])
  })

  it.each([
    ['sqlite', 'new SqliteUserProvider()'],
    ['postgres', 'new PostgresUserProvider()'],
    [undefined, ''],
  ])('projeto com banco %s compara com os modelos do mesmo banco (#122)', async (db, provider) => {
    const files = { 'package.json': JSON.stringify({ name: 'loja' }), 'app/server/index.ts': `initAuth(${provider})\n` }
    const asked: unknown[] = []
    const { run } = upgrade(project(files), {
      dryRun: true,
      createOld: (request) => {
        asked.push(request.db)
        write(request.path, OLD)
      },
      createNew: (request) => {
        asked.push(request.db)
        write(request.path, NEXT)
      },
    })
    expect(await run()).toBe('planned')
    expect(asked).toEqual([db, db])
  })

  it.each([
    ['1.25.0', false],
    ['1.26.0', true],
  ])('links conferidos não são ligados em quem vem de antes da 1.26: da %s, %s (#141)', async (from, typedLinks) => {
    let asked: boolean | undefined
    const { run } = upgrade(project({ 'package.json': JSON.stringify({ name: 'loja' }) }), {
      dryRun: true,
      from,
      targetVersion: '1.27.0',
      createOld: ({ path }) => write(path, OLD),
      createNew: (request) => {
        asked = request.typedLinks
        write(request.path, NEXT)
      },
    })
    expect(await run()).toBe('planned')
    expect(asked).toBe(typedLinks)
  })

  it('traz a versão nova num branch, com as mudanças do dono, e o branch original fica como estava', async () => {
    const dir = project(
      {
        'app/tela.tsx': 'minha tela\n',
        'app/minha.tsx': 'só minha\n',
        'core/server.ts': `ajuste meu\n${lines()}`,
        'package.json': JSON.stringify({ name: 'loja', dependencies: { react: '^19.2.0', stripe: '^18.0.0' } }),
      },
      ['app/demo.tsx'],
    )
    const { run, output } = upgrade(dir)
    expect(await run()).toBe('done')

    expect(git(dir, 'branch', '--show-current')).toBe('fluxstack-upgrade-1.24.0')
    expect(git(dir, 'status', '--porcelain')).toBe('')
    expect(git(dir, 'log', '-1', '--format=%an')).toBe('Dona')
    expect(read(dir, 'core/server.ts')).toBe(`ajuste meu\n${lines('novo')}`)
    expect(read(dir, 'app/tela.tsx')).toBe('minha tela\n')
    expect(read(dir, 'app/minha.tsx')).toBe('só minha\n')
    expect(read(dir, 'core/novo.ts')).toBe('novo\n')
    expect(JSON.parse(read(dir, 'package.json')).dependencies).toEqual({ react: '^19.3.1', stripe: '^18.0.0' })
    expect(read(dir, '.env')).toBe('SEGREDO=1\n')
    // Saiu do modelo e o dono não mexeu; e a demo que ele apagou não volta
    expect(existsSync(join(dir, 'core/saiu.ts'))).toBe(false)
    expect(existsSync(join(dir, 'app/demo.tsx'))).toBe(false)

    const text = output.join('\n')
    expect(text).toMatch(/juntou os dois:\n {2}core\/server\.ts/)
    expect(text).toContain('novas: NOVA')
    expect(text).toMatch(/Páginas novas.*\n {2}app\/client\/src\/pages\/preco\.tsx/)
    expect(text).toContain('git switch main && git merge fluxstack-upgrade-1.24.0')
    expect(git(dir, 'show', 'main:core/utils/version.ts')).toContain('1.23.2')

    expect(await run()).toBe('current')
  })

  it('testes do dono em Vitest: o script, as dependências e os testes do modelo antigo ficam; sem eles, vem o bun test', async () => {
    const pkg = (test: string, devDependencies: Record<string, string>) =>
      JSON.stringify({ name: 'loja', scripts: { test }, devDependencies })
    const old: Files = {
      ...OLD,
      'package.json': pkg('vitest', { vitest: '^5.1.2', jsdom: '^31.3.0' }),
      'vitest.config.ts': 'config\n',
      'tests/api.test.ts': "import { it } from 'vitest'\n",
    }
    const next: Files = {
      ...NEXT,
      'package.json': pkg('bun test', {}),
      'tests/api.test.ts': "import { it } from 'bun:test'\n",
      'tests/blog.test.ts': "import { it } from 'bun:test'\n",
    }
    const templates = {
      createOld: ({ path }: { path: string }) => write(path, old),
      createNew: ({ path }: { path: string }) => write(path, next),
    }
    const scripts = (dir: string) => JSON.parse(read(dir, 'package.json')).scripts
    const base = {
      'package.json': old['package.json'] ?? '',
      'vitest.config.ts': 'config\n',
      'tests/api.test.ts': old['tests/api.test.ts'] ?? '',
    }

    const mine = project({ ...base, 'tests/tela.test.tsx': `// @${'vitest'}-environment jsdom\n` })
    const { run, output } = upgrade(mine, templates)
    expect(await run()).toBe('done')
    expect(scripts(mine)).toEqual({ test: 'vitest' })
    expect(JSON.parse(read(mine, 'package.json')).devDependencies).toEqual({ vitest: '^5.1.2', jsdom: '^31.3.0' })
    expect(read(mine, 'tests/api.test.ts')).toContain("'vitest'")
    expect(existsSync(join(mine, 'tests/blog.test.ts'))).toBe(false)
    expect(existsSync(join(mine, 'vitest.config.ts'))).toBe(true)
    expect(output.join('\n')).toContain('os seus testes usam o Vitest')

    const untouched = project(base)
    expect(await upgrade(untouched, templates).run()).toBe('done')
    expect(scripts(untouched)).toEqual({ test: 'bun test' })
    expect(read(untouched, 'tests/blog.test.ts')).toContain('bun:test')
    expect(existsSync(join(untouched, 'vitest.config.ts'))).toBe(false)
  })

  describe('o Live num pacote só (fluxstack-live#84)', () => {
    const pkg = (dependencies: Record<string, string>) => JSON.stringify({ name: 'loja', dependencies })
    const TOOLS = (live: string) => `import { isLiveError } from '@fluxstack/${live}'\n${lines()}`
    const before = {
      '@fluxstack/live': '^0.14.0',
      '@fluxstack/live-client': '^0.14.0',
      '@fluxstack/live-react': '^0.14.0',
    }
    const templates: Partial<UpgradeOptions> = {
      createOld: ({ path }) =>
        write(path, { ...OLD, 'package.json': pkg(before), 'app/erros.ts': TOOLS('live-client') }),
      createNew: ({ path }) =>
        write(path, {
          ...NEXT,
          'package.json': pkg({ '@fluxstack/live': '^0.15.0' }),
          'app/erros.ts': TOOLS('live/client'),
        }),
    }
    const own = {
      'package.json': pkg({ ...before, '@fluxstack/live-redis': '^0.14.0', ioredis: '^5.0.0' }),
      // Do modelo, com uma linha do dono: o Git junta, e a linha dele também muda.
      'app/erros.ts': `${TOOLS('live-client')}export { Live } from "@fluxstack/live-react"\n`,
      'app/client/src/Chat.tsx':
        "import { useLive } from '@fluxstack/live-react'\n// o @fluxstack/live-react antigo\nexport const x = useLive\n",
      'tests/chat.test.ts':
        'import { testLive } from \'@fluxstack/live-client/testing\'\nvi.mock("@fluxstack/live-react")\nconst r = await import(`@fluxstack/live-redis`)\n',
      'app/server/zona.ts': "import { SpatialLiveRoom } from '@fluxstack/spatial-room'\n",
      'app/outro.ts': "import x from '@fluxstack/live-chart'\nimport { LiveRoom } from '@fluxstack/live'\n",
    }

    it('troca os imports do dono e tira os pacotes que saíram', async () => {
      const dir = project(own)
      const { run, output } = upgrade(dir, templates)
      expect(await run()).toBe('done')
      expect(read(dir, 'app/client/src/Chat.tsx')).toBe(
        "import { useLive } from '@fluxstack/live/react'\n// o @fluxstack/live-react antigo\nexport const x = useLive\n",
      )
      expect(read(dir, 'tests/chat.test.ts')).toBe(
        'import { testLive } from \'@fluxstack/live/client/testing\'\nvi.mock("@fluxstack/live/react")\nconst r = await import(`@fluxstack/live/redis`)\n',
      )
      expect(read(dir, 'app/server/zona.ts')).toContain("'@fluxstack/live/spatial'")
      expect(read(dir, 'app/erros.ts')).toBe(`${TOOLS('live/client')}export { Live } from "@fluxstack/live/react"\n`)
      expect(read(dir, 'app/outro.ts')).toBe(own['app/outro.ts'])
      expect(JSON.parse(read(dir, 'package.json')).dependencies).toEqual({
        '@fluxstack/live': '^0.15.0',
        ioredis: '^5.0.0',
      })
      expect(output.join('\n')).toMatch(/Imports do Live[^\n]*\n(?: {2}\S+\n?)*? {2}app\/client\/src\/Chat\.tsx/)
      expect(git(dir, 'status', '--porcelain')).toBe('')
    })

    it('o ensaio diz quais, e não escreve nada', async () => {
      const dir = project(own)
      const before = fingerprint(dir)
      const { run, output } = upgrade(dir, { ...templates, dryRun: true })
      expect(await run()).toBe('planned')
      expect(output.join('\n')).toContain('app/server/zona.ts')
      expect(fingerprint(dir)).toBe(before)
    })

    it('com conflitos, troca depois que o dono resolve, também no arquivo que ele resolveu', async () => {
      const mine = `meu topo\nimport '@fluxstack/live-react'\n${lines()}`
      const dir = project({ ...own, 'config/app.ts': mine })
      const { run, options } = upgrade(dir, templates)
      expect(await run()).toBe('conflicts')
      write(dir, { 'config/app.ts': mine })
      git(dir, 'add', 'config/app.ts')
      expect(continueUpgrade(options)).toBe('done')
      expect(read(dir, 'config/app.ts')).toContain("import '@fluxstack/live/react'")
      expect(read(dir, 'app/client/src/Chat.tsx')).toContain("'@fluxstack/live/react'")
      expect(git(dir, 'status', '--porcelain')).toBe('')
    })

    it('quem ainda não chegou nessa versão do Live não tem nada trocado', async () => {
      const dir = project({ ...own, 'package.json': pkg(before) })
      const { run } = upgrade(dir, {
        ...templates,
        createNew: ({ path }) => write(path, { ...NEXT, 'package.json': pkg(before) }),
      })
      expect(await run()).toBe('done')
      expect(read(dir, 'app/client/src/Chat.tsx')).toBe(own['app/client/src/Chat.tsx'])
    })
  })

  it('Live Component sem updatableFields é pendência: mostra arquivo, linha e a lista já com os campos que a tela grava', async () => {
    const component = (name: string, extra = '') =>
      `import { LiveComponent } from '@core/types/types'\n\nexport class ${name} extends LiveComponent<typeof ${name}.defaultState> {\n  static componentName = '${name}'\n  static publicActions = ['setValue'] as const\n${extra}  static defaultState = {\n    nome: '',\n    mensagem: '',\n    sala: '',\n    enviado: false,\n  }\n}\n`
    const dir = project({
      'app/server/live/LiveContato.ts': component('LiveContato'),
      'app/server/live/LiveEstoque.ts': component('LiveEstoque'),
      'app/server/live/LiveLivre.ts': component('LiveLivre'),
      'app/server/live/LivePronto.ts': component('LivePronto', "  static updatableFields = ['nome'] as const\n"),
      'app/client/src/live/Contato.tsx':
        "const contato = Live.use(LiveContato, { initialState: { sala: 'a', nome: '' } })\n<input {...contato.$field('nome', { syncOn: 'blur' })} />\ncontato.$set('mensagem', 'oi')\ncontato.$field('inventado')\n",
      'app/client/src/live/Estoque.tsx': 'const estoque = Live.use(LiveEstoque)\n<p>{estoque.nome}</p>\n',
      'app/client/src/live/Livre.tsx': 'const livre = Live.use(LiveLivre)\nlivre.$field(campo)\n',
    })
    const rehearsal = upgrade(dir, { dryRun: true })
    expect(await rehearsal.run()).toBe('planned')
    expect(rehearsal.output.join('\n')).toMatch(/vai faltar você fazer:[\s\S]*LiveContato\.ts:3/)

    const { run, output } = upgrade(dir)
    expect(await run()).toBe('done')
    const text = output.join('\n')
    expect(text).toContain(
      "app/server/live/LiveContato.ts:3  LiveContato\n    static updatableFields = ['nome', 'mensagem'] as const\n    static mountFields = ['sala'] as const",
    )
    expect(text).toContain('app/server/live/LiveEstoque.ts:3  LiveEstoque\n    static updatableFields = [] as const')
    expect(text).toMatch(
      /LiveLivre\.ts:3 {2}LiveLivre\n {4}static updatableFields = \['campo'\] as const {3}\(confira nas telas/,
    )
    expect(text).not.toContain('LivePronto')
    expect(text).not.toContain('Pronto no branch')
    expect(text).toContain('Falta você fazer')
    expect(text).toContain('git switch main && git merge fluxstack-upgrade-1.24.0')

    const { run: clean, output: quiet } = upgrade(project())
    expect(await clean()).toBe('done')
    expect(quiet.join('\n')).toContain('Pronto no branch')
    expect(quiet.join('\n')).not.toContain('Falta você fazer')
  })

  it('dono que mudou auth/index.ts e ficou com o arquivo novo: avisa que as contas estão na memória e o que escrever', async () => {
    const auth = 'app/server/auth/index.ts'
    const entry = { 'app/server/index.ts': 'initAuth()\n' }
    const templates = {
      createOld: ({ path }: { path: string }) => write(path, { ...OLD, ...entry, [auth]: lines() }),
      createNew: ({ path }: { path: string }) => write(path, { ...NEXT, ...entry, [auth]: lines('provider novo') }),
    }
    const dir = project({
      ...entry,
      [auth]: lines('contas no meu banco'),
      'app/server/auth/providers/MinhasContas.ts': 'export class MinhasContas implements UserProvider {}\n',
    })
    const { run, options, output } = upgrade(dir, templates)
    expect(await run()).toBe('conflicts')
    git(dir, 'checkout', '--theirs', '--', auth)
    git(dir, 'add', auth)
    output.length = 0
    expect(continueUpgrade(options)).toBe('done')
    const text = output.join('\n')
    expect(text).toContain('contas e sessões estão na memória')
    expect(text).toContain('initAuth({ provider: new MinhasContas()')
    expect(text).not.toContain('Pronto no branch')

    // Quem não mexeu no arquivo usa a memória porque quis
    const other = project(entry)
    const { run: clean, output: quiet } = upgrade(other, templates)
    expect(await clean()).toBe('done')
    expect(quiet.join('\n')).not.toContain('na memória')
  })

  it('das notas do CHANGELOG, mostra só as que valem para o projeto, em dois grupos', async () => {
    const changelog = `## [1.24.0]
### Mudanças que pedem atenção ao atualizar
- Quem mudou \`core/server.ts\` junta a linha nova. <!-- upgrade: precisa; mudou=core/server.ts -->
- \`antigo()\` saiu. <!-- upgrade: precisa; usa=antigo( -->
- Apague \`SEGREDO\`. <!-- upgrade: precisa; env=SEGREDO -->
- Projetos com banco migram as tabelas. <!-- upgrade: precisa; banco=sqlite -->
- A sessão vence sem uso. <!-- upgrade: saber -->
- O build confere os tipos. <!-- upgrade: acusa -->
- Como atualizar. <!-- upgrade: nunca -->`
    const mine = upgrade(project({ 'core/server.ts': `ajuste meu\n${lines()}`, 'app/minha.ts': 'antigo()\n' }), {
      changelog,
      dryRun: true,
    })
    await mine.run()
    const text = mine.output.join('\n')
    expect(text).toMatch(
      /Precisa fazer, pelo que há no seu projeto \(3\):\n {2}- Quem mudou .*\n {2}- `antigo\(\)` saiu\.\n {2}- Apague `SEGREDO`\.\n\nBom saber \(1\):\n {2}- A sessão vence sem uso\.\n\nOutras 1 mudanças são acusadas/,
    )
    expect(text).not.toContain('Como atualizar')
    expect(text).not.toContain('migram as tabelas')

    // O modelo já chamava `antigo()` num arquivo que o dono só tocou em outra linha: não é uso dele
    const model = {
      createOld: ({ path }: { path: string }) => write(path, { ...OLD, 'app/tela.tsx': `antigo()\n${lines()}` }),
    }
    const other = upgrade(project({ 'app/tela.tsx': `antigo()\n${lines('meu')}`, '.env': 'PORT=1\n' }), {
      changelog,
      dryRun: true,
      ...model,
    })
    await other.run()
    expect(other.output.join('\n')).not.toContain('Precisa fazer')
    expect(other.output.join('\n')).toContain('Bom saber (1)')
  })

  it('nota com script=: vale para o script que o dono escreveu, e não para o do modelo, que a versão nova tira', async () => {
    const changelog = `## [1.24.0]
### Mudanças que pedem atenção ao atualizar
- Troque \`make:component\` por \`make:live\`. <!-- upgrade: precisa; script=make:component -->`
    const pkg = (scripts: Record<string, string>) => JSON.stringify({ name: 'loja', scripts }, null, 2)
    const live = { 'make:live': 'bun run core/cli/index.ts make:live' }
    const before = { ...live, 'make:component': 'bun run core/cli/index.ts make:component' }
    const options = {
      changelog,
      dryRun: true,
      createOld: ({ path }: { path: string }) => write(path, { ...OLD, 'package.json': pkg(before) }),
      createNew: ({ path }: { path: string }) => write(path, { ...NEXT, 'package.json': pkg(live) }),
    }
    const untouched = upgrade(project({ 'package.json': pkg(before) }), options)
    await untouched.run()
    expect(untouched.output.join('\n')).not.toContain('Precisa fazer')

    const own = { ...before, placar: 'bun run make:component Placar' }
    const mine = upgrade(project({ 'package.json': pkg(own) }), options)
    await mine.run()
    expect(mine.output.join('\n')).toContain(
      'Precisa fazer, pelo que há no seu projeto (1):\n  - Troque `make:component` por `make:live`.',
    )
  })

  it('nota com usa=: a linha que é só comentário não conta; a que tem código depois do comentário, sim', async () => {
    const changelog = `## [1.24.0]
### Mudanças que pedem atenção ao atualizar
- \`antigo()\` saiu. <!-- upgrade: precisa; usa=antigo( -->`
    const shown = async (code: string) => {
      const { run, output } = upgrade(project({ 'app/meu.ts': code }), { dryRun: true, changelog })
      await run()
      return output.join('\n').includes('`antigo()` saiu.')
    }
    expect(await shown('/* antigo() */\n// antigo()\n')).toBe(false)
    expect(await shown('/* avisa */ antigo()\n')).toBe(true)
  })

  it('o que saiu na 1.27.0: script que chama make:component e plugin que registra texto são pendências, com arquivo e linha (#173)', async () => {
    const pkg = (scripts: Record<string, string>) => JSON.stringify({ name: 'loja', scripts }, null, 2)
    const live = { 'make:live': 'flux make:live' }
    const before = { ...live, 'make:component': 'bun run core/cli/index.ts make:component' }
    const templates = {
      createOld: ({ path }: { path: string }) => write(path, { ...OLD, 'package.json': pkg(before) }),
      createNew: ({ path }: { path: string }) => write(path, { ...NEXT, 'package.json': pkg(live) }),
    }
    const dir = project({
      'package.json': pkg({ ...before, placar: 'bun run make:component Placar' }),
      'plugins/avisos/index.ts':
        "export default {\n  name: 'avisos',\n  setup: (context) => context.clientHooks.register('onEdenInit', 'avisar()'),\n}\n",
    })
    const script =
      '  package.json:5  "placar": "bun run make:component Placar"\n    "placar": "bun run make:live Placar"'
    const call =
      "  plugins/avisos/index.ts:3  setup: (context) => context.clientHooks.register('onEdenInit', 'avisar()'),"

    // As duas linhas do CHANGELOG desta versão, como estão nele: só para quem ainda usa o que saiu
    const real = { changelog: readFileSync('CHANGELOG.md', 'utf-8'), from: '1.26.0', targetVersion: '1.27.0' }
    const notes = [
      '  - Troque `make:component` por `make:live` nos seus scripts',
      '  - Plugin que manda código para o navegador como texto (`context.clientHooks.register`) deixou de funcionar',
    ]
    const rehearsal = upgrade(dir, { dryRun: true, ...templates, ...real })
    expect(await rehearsal.run()).toBe('planned')
    const planned = rehearsal.output.join('\n')
    expect(planned).toMatch(/Precisa fazer, pelo que há no seu projeto \(\d+\):/)
    for (const note of notes) expect(planned).toContain(note)
    expect(planned).toContain('Depois de atualizar, vai faltar você fazer:')
    expect(planned).toContain(script)
    expect(planned).toContain(call)
    // O script do modelo, que a versão nova tira, ainda está no projeto, na linha 5: não é pendência
    expect(read(dir, 'package.json')).toContain('"make:component": "bun run core/cli/index.ts make:component"')
    expect(planned).not.toContain('"make:component":')

    const { run, output } = upgrade(dir, templates)
    expect(await run()).toBe('done')
    const text = output.join('\n')
    expect(text).toContain('Falta você fazer')
    expect(text).toContain(script)
    expect(text).toContain(call)
    expect(text).not.toContain('Pronto no branch')
    // A linha dita é a do arquivo como ficou
    expect(read(dir, 'package.json').split('\n')[4]).toBe('    "placar": "bun run make:component Placar"')
    expect(JSON.parse(read(dir, 'package.json')).scripts).toEqual({ ...live, placar: 'bun run make:component Placar' })

    const untouched = project({ 'package.json': pkg(before) })
    const quiet = upgrade(untouched, { dryRun: true, ...templates, ...real })
    expect(await quiet.run()).toBe('planned')
    for (const note of notes) expect(quiet.output.join('\n')).not.toContain(note)
    expect(quiet.output.join('\n')).not.toContain('vai faltar você fazer')

    // O gerador de plugins da 1.19 à 1.23 citava a chamada em comentários: quem só tem isso não a usa
    const commented = project({
      'package.json': pkg(before),
      'plugins/limpo/client/index.ts':
        "/**\n * use `context.clientHooks.register()` from within setup()\n */\n// make:component\nexport const VERSION = '1.0.0'\n",
    })
    const silent = upgrade(commented, { dryRun: true, ...templates, ...real })
    expect(await silent.run()).toBe('planned')
    for (const note of notes) expect(silent.output.join('\n')).not.toContain(note)

    // A nota do CHANGELOG e a lista com arquivo e linha aparecem juntas, ou nenhuma das duas
    const both = async (code: string) => {
      const dir = project({ 'package.json': pkg(before), 'plugins/x/index.ts': code })
      const { run, output } = upgrade(dir, { dryRun: true, ...templates, ...real })
      expect(await run()).toBe('planned')
      const text = output.join('\n')
      return [text.includes(notes[1] ?? ''), text.includes('  plugins/x/index.ts:')]
    }
    expect(await both('const hooks = context.clientHooks\n')).toEqual([true, true])
    expect(await both('/* avisa */ context.clientHooks.register(a, b)\n')).toEqual([true, true])
    expect(await both("/*\n antes: context.clientHooks.register('a', 'b')\n*/\n")).toEqual([false, false])
    expect(
      await both("export default { name: 'csrf-protection', setup: (c) => c.clientHooks.register('onEdenInit', x) }\n"),
    ).toEqual([false, false])

    const clean = upgrade(untouched, templates)
    expect(await clean.run()).toBe('done')
    expect(clean.output.join('\n')).toContain('Pronto no branch')
    expect(clean.output.join('\n')).not.toContain('Falta você fazer')
  })

  it('--dry-run mostra o plano e não escreve nada, nem no .git', async () => {
    const dir = project({ 'core/server.ts': `ajuste meu\n${lines()}` })
    const before = fingerprint(dir)
    const { run, output } = upgrade(dir, { dryRun: true })
    expect(await run()).toBe('planned')
    expect(fingerprint(dir)).toBe(before)
    expect(output.join('\n')).toContain('A core/novo.ts')
  })

  it('para no conflito, explica, e --continue termina', async () => {
    const dir = project({ 'core/server.ts': lines('meu') })
    const { run, output, options } = upgrade(dir)
    expect(await run()).toBe('conflicts')
    expect(output.join('\n')).toContain('core/server.ts')
    expect(read(dir, 'core/server.ts')).toContain('<<<<<<<')
    expect(read(dir, 'core/novo.ts')).toBe('novo\n')

    await expect(run()).rejects.toThrow(/pela metade[\s\S]*--continue[\s\S]*git switch main/)
    expect(() => continueUpgrade(options)).toThrow('core/server.ts')
    git(dir, 'add', 'core/server.ts') // esqueceu os marcadores
    expect(() => continueUpgrade(options)).toThrow('core/server.ts')

    writeFileSync(join(dir, 'core/server.ts'), lines('meu e novo'))
    git(dir, 'add', 'core/server.ts')
    expect(continueUpgrade(options)).toBe('done')
    expect(git(dir, 'status', '--porcelain')).toBe('')
  })

  it('interrompida depois de aplicar e antes de conferir: pede o --continue, e não o merge', async () => {
    const dir = project()
    const { run, options } = upgrade(dir)
    await run()
    git(dir, 'config', '--unset', 'branch.fluxstack-upgrade-1.24.0.fluxstackChecked')
    await expect(run()).rejects.toThrow('--continue')
    expect(continueUpgrade(options)).toBe('done')
    expect(await run()).toBe('current')
  })

  it('interrompida enquanto escrevia: não continua dali, e os comandos dados limpam tudo', async () => {
    const dir = project()
    // Como o Git fica se é morto no meio: branch criado, arquivos pela metade e a trava
    git(dir, 'switch', '-qc', 'fluxstack-upgrade-1.24.0')
    git(dir, 'config', 'branch.fluxstack-upgrade-1.24.0.fluxstackFrom', 'main')
    write(dir, { 'core/novo.ts': 'novo\n', 'core/utils/version.ts': NEXT['core/utils/version.ts'] ?? '' })
    writeFileSync(join(dir, '.git/index.lock'), '')

    const { run, options } = upgrade(dir)
    expect(() => continueUpgrade(options)).toThrow('Não dá para continuar')
    const message = await run().then(String, String)
    expect(message).toMatch(/rm ".*index\.lock"/)
    rmSync(join(dir, '.git/index.lock'))
    for (const [, command = ''] of message.matchAll(/^ {2}git ([^(\n]+)/gm)) git(dir, ...command.trim().split(' '))
    expect(git(dir, 'status', '--porcelain')).toBe('')
    expect(await run()).toBe('done')
  })

  it('os comandos de desistir devolvem o projeto como estava', async () => {
    const dir = project({ 'core/server.ts': lines('meu') })
    const commit = git(dir, 'rev-parse', 'HEAD')
    const { run, output } = upgrade(dir)
    await run()
    // O dev e o build da versão nova geram as listas do Live numa pasta que o .gitignore antigo não conhece
    writeLiveFiles(dir)
    writeServerEntry('app/server/index.ts', dir)
    expect(readdirSync(join(dir, '.fluxstack')).length).toBeGreaterThan(3)
    // Esta quem escreve é o `@fluxstack/live`, no dev
    write(dir, {
      'app/server/live/auto-generated-components.ts': 'gerado\n',
      'app/client/.live-stubs/LiveX.js': 'gerado\n',
    })
    const undo = output.slice(output.indexOf('Para desistir e voltar a como estava:') + 1)
    for (const command of undo.filter((line) => line.startsWith('  git '))) {
      git(dir, ...command.trim().split(' ').slice(1))
    }
    expect(git(dir, 'rev-parse', 'HEAD')).toBe(commit)
    expect(git(dir, 'status', '--porcelain')).toBe('')
    expect(git(dir, 'branch', '--format=%(refname:short)')).toBe('main')
  })

  it('arquivo mudado pelo dono, que a versão nova apagou de uma pasta que agora ignora, continua no projeto', async () => {
    const dir = project({ 'app/.gerado/a.js': lines('meu') })
    const { run } = upgrade(dir, {
      createOld: ({ path }) => write(path, { ...OLD, 'app/.gerado/a.js': lines() }),
      createNew: ({ path }) => write(path, { ...NEXT, '.gitignore': 'node_modules/\n.env\napp/.gerado/\n' }),
    })
    expect(await run()).toBe('done')
    expect(read(dir, 'app/.gerado/a.js')).toBe(lines('meu'))
    expect(git(dir, 'ls-files', 'app/.gerado')).toBe('app/.gerado/a.js')
  })

  it('arquivo de core/ que o dono mudou e a versão nova apagou é conflito', async () => {
    const dir = project({ 'core/saiu.ts': lines('meu') })
    const { run, output } = upgrade(dir)
    expect(await run()).toBe('conflicts')
    expect(output.join('\n')).toContain('core/saiu.ts (você mudou, a versão nova apagou)')
  })

  it('no arquivo que você mudou e a versão nova apagou, diz para onde ele foi e dá o comando que mostra a sua mudança', async () => {
    const nav = 'app/client/src/framework/RscNav.tsx'
    const dir = project({ [nav]: lines('minha marca') })
    const { run, output } = upgrade(dir, { createOld: ({ path }) => write(path, { ...OLD, [nav]: lines() }) })
    expect(await run()).toBe('conflicts')
    const text = output.join('\n')
    expect(text).toContain('agora é app/client/src/components/SiteHeader.tsx')
    const [, command = ''] = /a sua mudança: git (diff \S+ main -- \S+)/.exec(text) ?? []
    expect(git(dir, ...command.split(' '))).toContain('+minha marca')
  })

  describe('as telas do framework foram para o pacote (#116)', () => {
    const at = (name: string) => `app/client/src/framework/${name}`
    const pointer = "export * from '@core/client/framework/RscLink'\n"
    const templates = {
      createOld: ({ path }: { path: string }) =>
        write(path, {
          ...OLD,
          [at('RscLink.tsx')]: lines(),
          [at('router.ts')]: lines(),
          [at('entry.ssr.tsx')]: lines(),
        }),
      createNew: ({ path }: { path: string }) => write(path, { ...NEXT, [at('RscLink.tsx')]: pointer }),
    }

    it('arquivo que virou uma linha: diz que o código mora no pacote e para onde levar a mudança', async () => {
      const dir = project({
        [at('RscLink.tsx')]: lines('meu'),
        [at('router.ts')]: lines(),
        [at('entry.ssr.tsx')]: lines(),
      })
      const { run, output } = upgrade(dir, templates)
      expect(await run()).toBe('conflicts')
      const text = output.join('\n')
      expect(text).toContain('o código dele agora mora em node_modules/fluxstack/client/framework/RscLink.tsx')
      expect(text).toContain(`git checkout --theirs -- ${at('RscLink.tsx')}`)
      expect(text).toContain('bun patch fluxstack')
    })

    it('arquivo interno que saiu do projeto: manda apagar, e não procurar outro no lugar', async () => {
      const dir = project({
        [at('RscLink.tsx')]: lines(),
        [at('router.ts')]: lines('meu'),
        [at('entry.ssr.tsx')]: lines(),
      })
      const { run, output } = upgrade(dir, templates)
      expect(await run()).toBe('conflicts')
      const text = output.join('\n')
      expect(text).toContain('agora mora em node_modules/fluxstack/client/framework/router.ts')
      expect(text).toContain(`git rm ${at('router.ts')}`)
      expect(text).toContain('bun patch fluxstack')
      expect(text).not.toContain('refaça-a no arquivo que ficou no lugar')
    })

    it('entry.ssr.tsx do dono (CSS-in-JS): cita o guia que o põe no vite.config.ts', async () => {
      const dir = project({
        [at('RscLink.tsx')]: lines(),
        [at('router.ts')]: lines(),
        [at('entry.ssr.tsx')]: lines('meu'),
      })
      const { run, output } = upgrade(dir, templates)
      expect(await run()).toBe('conflicts')
      expect(output.join('\n')).toContain('LLMD/resources/libraries.md')
    })
  })

  describe('config/system foi para o pacote (#116)', () => {
    const file = 'config/system/server.config.ts'
    const fields = (port: number, define = '../../core/config/define') =>
      `import { config, defineConfig } from '${define}'\n\nexport const serverConfig = defineConfig({\n  port: config.number('PORT', ${port}),\n  host: config.string('HOST', 'localhost'),\n})\n\nexport default serverConfig\n`
    const pointer = `// Os campos moram em node_modules/fluxstack/${file}.\nexport * from 'fluxstack/${file.replace(/\.ts$/, '')}'\nexport { default } from 'fluxstack/${file.replace(/\.ts$/, '')}'\n`
    const templates = {
      createOld: ({ path }: { path: string }) => write(path, { ...OLD, [file]: fields(3000) }),
      createNew: ({ path }: { path: string }) => write(path, { ...NEXT, [file]: pointer }),
    }

    it('quem não mudou nada ali atualiza sem conflito', async () => {
      const dir = project({ [file]: fields(3000) })
      const { run, output } = upgrade(dir, templates)
      expect(await run()).toBe('done')
      expect(read(dir, file)).toBe(pointer)
      expect(output.join('\n')).not.toContain('Falta você fazer')
    })

    it('padrão mudado é conflito: diz para onde o valor vai e mostra a mudança', async () => {
      const dir = project({ [file]: fields(4000) })
      const { run, output, options } = upgrade(dir, templates)
      expect(await run()).toBe('conflicts')
      const text = output.join('\n')
      expect(text).toContain(`${file} (os dois lados mudaram as mesmas linhas)`)
      expect(text).toContain(`os campos agora moram em node_modules/fluxstack/${file}`)
      expect(text).toContain(`git checkout --theirs -- ${file}`)
      expect(text).toMatch(/valor padrão vai para o \.env/)
      expect(text).toContain('config/<nome>.config.ts')
      const [, command = ''] = /a sua mudança: git (diff \S+ main -- \S+)/.exec(text) ?? []
      expect(git(dir, ...command.split(' '))).toContain("+  port: config.number('PORT', 4000),")

      git(dir, 'checkout', '--theirs', '--', file)
      git(dir, 'add', file)
      output.length = 0
      expect(continueUpgrade(options)).toBe('done')
      expect(read(dir, file)).toBe(pointer)
      expect(output.join('\n')).toContain('Pronto no branch')
    })

    it('o --dry-run já diz o que fazer com o conflito', async () => {
      const { run, output } = upgrade(project({ [file]: fields(4000) }), { ...templates, dryRun: true })
      expect(await run()).toBe('planned')
      expect(output.join('\n')).toMatch(
        /Conflitos, que você resolve:\n {2}config\/system\/server\.config\.ts \(.*\)\n {4}os campos agora moram em node_modules\/fluxstack\//,
      )
    })

    it('quem fica com o arquivo antigo é avisado no fim: o framework não lê mais dali', async () => {
      const dir = project({ [file]: fields(4000) })
      const { run, output, options } = upgrade(dir, templates)
      expect(await run()).toBe('conflicts')
      git(dir, 'checkout', '--ours', '--', file)
      git(dir, 'add', file)
      output.length = 0
      expect(continueUpgrade(options)).toBe('done')
      const text = output.join('\n')
      expect(text).toContain('Falta você fazer')
      expect(text).toContain(`${file} ainda declara os campos`)
      // As duas linhas que o arquivo deve ter, prontas para colar
      for (const line of pointer.trim().split('\n').slice(1)) expect(text).toContain(`    ${line}`)
      expect(text).toContain('valor padrão vai para o .env')
      expect(text).not.toContain('Pronto no branch')
    })

    it('quem deixa o arquivo novo e põe nele um campo seu não é avisado: ele já aponta para o pacote', async () => {
      const dir = project({ [file]: fields(4000) })
      const { run, output, options } = upgrade(dir, templates)
      expect(await run()).toBe('conflicts')
      write(dir, {
        [file]: `import { config, defineConfig } from '../../core/config/define'\n${pointer}export const loja = defineConfig({ frete: config.number('FRETE', 20) })\n`,
      })
      git(dir, 'add', file)
      output.length = 0
      expect(continueUpgrade(options)).toBe('done')
      expect(output.join('\n')).not.toContain('Falta você fazer')
    })

    describe('parte do framework que o dono troca em config/index.ts', () => {
      const index = 'config/index.ts'
      const from = (plugins: string) =>
        `export { serverConfig } from './system/server.config'\n// um\n// dois\nexport { pluginsConfig } from '${plugins}'\nexport { fluxStackConfig } from './fluxstack.config'\n`
      const system = (name: string) => `export * from 'fluxstack/config/system/${name}.config'\n`
      const shared = {
        [index]: from('./system/plugins.config'),
        'config/plugins.config.ts': `export { pluginsConfig as default, pluginsConfig } from './system/plugins.config'\n`,
        'config/fluxstack.config.ts': `export { fluxStackConfig } from './system/fluxstack.config'\n`,
      }
      const files = (edits: Record<string, string>) => ({
        ...shared,
        'config/system/plugins.config.ts': `export const pluginsConfig = {}\n`,
        'config/system/fluxstack.config.ts': `export const fluxStackConfig = {}\n`,
        ...edits,
      })
      const upgraded = async (edits: Record<string, string>, dryRun = false) => {
        const dir = project(files(edits))
        const { run, output } = upgrade(dir, {
          dryRun,
          createOld: ({ path }) => write(path, { ...OLD, ...files({}) }),
          createNew: ({ path }) =>
            write(path, {
              ...NEXT,
              ...shared,
              'config/system/plugins.config.ts': system('plugins'),
              'config/system/fluxstack.config.ts': system('fluxstack'),
            }),
        })
        expect(await run()).toBe(dryRun ? 'planned' : 'done')
        return output.join('\n')
      }
      const mine = `import { pluginsConfig as base } from './system/plugins.config'\n\nexport const pluginsConfig = { ...base, swaggerEnabled: false }\n`

      it.each([
        [
          'num arquivo seu',
          { [index]: from('./meus-plugins'), 'config/meus-plugins.ts': mine },
          'config/meus-plugins.ts',
        ],
        [
          'no arquivo que o modelo já tinha',
          { [index]: from('./plugins.config'), 'config/plugins.config.ts': mine },
          'config/plugins.config.ts',
        ],
        [
          'no próprio config/index.ts',
          {
            [index]: `${mine.replace('export const', 'const')}export { pluginsConfig }\n${from('./system/plugins.config').replace(/^export \{ pluginsConfig.*\n/m, '')}`,
          },
          index,
        ],
        [
          'importado e exportado depois, pelo default',
          {
            [index]: `import meus from '@config/meus'\nexport { meus as pluginsConfig }\n`,
            'config/meus.ts': `${mine.replace('export const', 'const')}export default pluginsConfig\n`,
          },
          'config/meus.ts',
        ],
      ])('%s: avisa no fim que o framework não lê mais dali', async (_onde, edits, file) => {
        const text = await upgraded(edits)
        expect(text).toContain('Falta você fazer')
        expect(text).toContain(`pluginsConfig, que vem de ${file}`)
        expect(text).toContain('node_modules/fluxstack/config/system/plugins.config.ts')
        expect(text).not.toContain('serverConfig, que')
        expect(text).not.toContain('fluxStackConfig, que')
      })

      it('o --dry-run também diz', async () => {
        const text = await upgraded({ [index]: from('./meus-plugins'), 'config/meus-plugins.ts': mine }, true)
        expect(text).toContain('Depois de atualizar, vai faltar você fazer:')
        expect(text).toContain('pluginsConfig, que vem de config/meus-plugins.ts')
        expect(await upgraded({}, true)).not.toContain('vai faltar você fazer')
      })

      it('também a configuração inteira, em config/fluxstack.config.ts', async () => {
        const text = await upgraded({
          'config/fluxstack.config.ts': `import { fluxStackConfig as base } from './system/fluxstack.config'\nexport const fluxStackConfig = { ...base }\n`,
        })
        expect(text).toContain('fluxStackConfig, que vem de config/fluxstack.config.ts')
      })

      it.each([
        ['nada', {}],
        ['só o caminho, por um arquivo que aponta para config/system', { [index]: from('./plugins.config') }],
        [
          'uma configuração do projeto a mais',
          {
            [index]: `${from('./system/plugins.config')}export { lojaConfig } from './loja.config'\n// export const pluginsConfig = {}\n`,
            'config/loja.config.ts': 'export const lojaConfig = {}\n',
          },
        ],
        [
          // O framework nunca leu esta pelo @config; quem lê é o código de app/, e continua valendo.
          'uma parte que só o app lê',
          { [index]: `${from('./system/plugins.config')}export const databaseConfig = {}\n` },
        ],
      ])('não avisa quem mudou %s', async (_oque, edits) => {
        expect(await upgraded(edits)).not.toContain('Falta você fazer')
      })
    })

    // Quem veio da 1.25 para a 1.26 pelo `upgrade` ficou com eles desligados; o modelo da 1.26 os traz ligados.
    it('links conferidos desligados na 1.26 continuam desligados, sem conflito num arquivo que o dono não mudou', async () => {
      const build = 'config/system/build.config.ts'
      const links = (on: boolean) => `export const build = {\n  typedLinks: config.boolean('TYPED_LINKS', ${on}),\n}\n`
      const moved = `export * from 'fluxstack/config/system/build.config'\n`
      const asked: (boolean | undefined)[] = []
      const run = (dir: string) =>
        upgrade(dir, {
          from: '1.26.0',
          targetVersion: '1.27.0',
          createOld: ({ path }) => write(path, { ...OLD, [build]: links(true) }),
          createNew: ({ path, typedLinks }) => {
            asked.push(typedLinks)
            write(path, { ...NEXT, [build]: moved })
          },
        }).run()

      const upgraded = project({ [build]: links(false) })
      expect(await run(upgraded)).toBe('done')
      expect(read(upgraded, build)).toBe(moved)
      expect(await run(project({ [build]: links(true) }))).toBe('done')
      expect(asked).toEqual([false, true])
    })

    it('o arquivo dos textos do Swagger é do projeto: mudado, não é conflito nem pendência', async () => {
      const swagger = 'config/system/swagger.config.ts'
      const texts = (...groups: string[]) =>
        `export const swaggerTags = [\n${groups.map((name) => `  { name: '${name}' },\n`).join('')}]\n`
      const dir = project({ [file]: fields(3000), [swagger]: texts('Health', 'Produtos') })
      const { run, output } = upgrade(dir, {
        createOld: ({ path }) => write(path, { ...OLD, [file]: fields(3000), [swagger]: texts('Health') }),
        createNew: ({ path }) =>
          write(path, {
            ...NEXT,
            [file]: pointer,
            [swagger]: texts('Health'),
          }),
      })
      expect(await run()).toBe('done')
      expect(read(dir, swagger)).toContain('Produtos')
      expect(output.join('\n')).not.toContain('Falta você fazer')
    })

    describe('os textos do Swagger chegam por opção, numa linha de app/server/index.ts', () => {
      const entry = 'app/server/index.ts'
      const server = (auth: string, ...plugins: string[]) =>
        `${auth}\n\n// um\n// dois\n// três\n\nconst framework = new FluxStackFramework()\n${plugins.map((plugin) => `  .use(${plugin})\n`).join('')}\nawait framework.listen()\n`
      const withTexts = 'swaggerPlugin.with({ intro: swaggerIntro })'
      const entries = {
        createOld: ({ path }: { path: string }) =>
          write(path, { ...OLD, [entry]: server('initAuth()', 'swaggerPlugin', 'livePlugin') }),
        createNew: ({ path }: { path: string }) =>
          write(path, { ...NEXT, [entry]: server('initAuth()', withTexts, 'livePlugin') }),
      }

      it('plugin do dono longe dessa linha: o Git junta os dois', async () => {
        const dir = project({ [entry]: server('initAuth()', 'swaggerPlugin', 'livePlugin', 'lojaPlugin') })
        expect(await upgrade(dir, entries).run()).toBe('done')
        expect(read(dir, entry)).toBe(server('initAuth()', withTexts, 'livePlugin', 'lojaPlugin'))
      })

      it('plugin do dono colado nela, antes ou depois: fica o dele e a linha nova, sem conflito', async () => {
        for (const plugins of [
          ['lojaPlugin', 'swaggerPlugin', 'livePlugin'],
          ['swaggerPlugin', 'lojaPlugin', 'livePlugin'],
        ]) {
          const dir = project({ [entry]: server('initAuth()', ...plugins) })
          const { run, output } = upgrade(dir, entries)
          expect(await run()).toBe('done')
          const expected = plugins.map((name) => (name === 'swaggerPlugin' ? withTexts : name))
          expect(read(dir, entry)).toBe(server('initAuth()', ...expected))
          expect(output.join('\n')).toMatch(/juntou os dois:\n {2}app\/server\/index\.ts/)
          expect(output.join('\n')).not.toContain('Falta você fazer')
        }
      })

      it('o dono mudou a própria linha: é conflito, e quem fica só com o lado novo é avisado do plugin que saiu', async () => {
        const mine = ['swaggerPlugin.as("docs")', 'lojaPlugin', 'livePlugin']
        const dir = project({ [entry]: server('initAuth()', ...mine) })
        const { run, output, options } = upgrade(dir, entries)
        expect(await run()).toBe('conflicts')
        const text = output.join('\n')
        expect(text).toContain(`${entry} (os dois lados mudaram as mesmas linhas)`)
        expect(text).toContain('troque só a linha .use(swaggerPlugin) pela nova, .use(swaggerPlugin.with({ ... }))')
        expect(text).toContain('mantenha os seus outros .use(...)')

        git(dir, 'checkout', '--theirs', '--', entry)
        git(dir, 'add', entry)
        output.length = 0
        expect(continueUpgrade(options)).toBe('done')
        expect(output.join('\n')).toContain('app/server/index.ts: .use(lojaPlugin)')
        expect(output.join('\n')).toContain('Falta você fazer')
      })

      it('conflito em outro trecho do arquivo não fala do Swagger', async () => {
        const dir = project({ [entry]: server('initAuth({ provider: meu })', 'swaggerPlugin', 'livePlugin') })
        const { run, output } = upgrade(dir, {
          ...entries,
          createNew: ({ path }) =>
            write(path, { ...NEXT, [entry]: server('initAuth({ sessionStore: novo })', withTexts, 'livePlugin') }),
        })
        expect(await run()).toBe('conflicts')
        expect(output.join('\n')).toContain(`${entry} (os dois lados mudaram as mesmas linhas)`)
        expect(output.join('\n')).not.toContain('swaggerPlugin.with')
        expect(read(dir, entry)).toContain(`  .use(${withTexts})`)
      })
    })
  })

  it('arquivo do framework que virou arquivo do projeto leva junto o que o dono mudou nele', async () => {
    const [before, after] = ['app/client/src/framework/Topo.tsx', 'app/client/src/components/Topo.tsx']
    const files = (path: string, brand: string) => ({ [path]: lines(brand, 'sete', 'oito') })
    const templates = {
      createOld: ({ path }: { path: string }) => write(path, { ...OLD, ...files(before, 'FluxStack') }),
      createNew: ({ path }: { path: string }) =>
        write(path, { ...NEXT, [after]: `topo\n${lines('FluxStack', 'sete')}` }),
    }
    const dir = project(files(before, 'Minha Loja'))
    expect(await upgrade(dir, templates).run()).toBe('done')
    expect(read(dir, after)).toBe(`topo\n${lines('Minha Loja', 'sete')}`)
    expect(existsSync(join(dir, before))).toBe(false)

    // Se o Git não reconhecer a mudança de pasta, a versão do dono não pode sair do site calada.
    const other = project(files(before, 'Minha Loja'))
    expect(await upgrade(other, { ...templates, createNew: ({ path }) => write(path, NEXT) }).run()).toBe('conflicts')
  })

  it('página de exemplo que o dono trocou fica como está; a moldura com `_` é conflito', async () => {
    const pages = 'app/client/src/pages'
    const files = (text: string) => ({ [`${pages}/index.tsx`]: `${text}\n`, [`${pages}/_layout.tsx`]: `${text}\n` })
    const { run, output } = upgrade(project(files('minha')), {
      createOld: ({ path }) => write(path, { ...OLD, ...files('modelo') }),
      createNew: ({ path }) => write(path, { ...NEXT, ...files('modelo novo') }),
    })
    expect(await run()).toBe('conflicts')
    const text = output.join('\n')
    expect(text).toMatch(/Fica como você deixou:\n {2}app\/client\/src\/pages\/index\.tsx/)
    expect(text).toMatch(/1 arquivo\(s\) para você resolver:\n {2}app\/client\/src\/pages\/_layout\.tsx/)
  })

  it('recusa projeto com mudanças sem commit, e segue sem o histórico original', async () => {
    const dir = project()
    writeFileSync(join(dir, 'app/tela.tsx'), 'pela metade\n')
    await expect(upgrade(dir).run()).rejects.toThrow('sem commit')
    expect(git(dir, 'branch', '--show-current')).toBe('main')

    rmSync(join(dir, '.git'), { recursive: true, force: true, maxRetries: 5 })
    git(dir, 'init', '-q', '-b', 'main')
    git(dir, 'config', 'user.name', 'Dona')
    git(dir, 'config', 'user.email', 'dona@exemplo.com')
    commitAll(dir)
    expect(await upgrade(dir).run()).toBe('done')
    expect(read(dir, 'app/tela.tsx')).toBe('pela metade\n')
  })

  it('projeto sem Git: o --dry-run não cria um, e a atualização guarda antes como ele estava', async () => {
    const dir = join(tmpRoot, 'sem-git')
    write(dir, { ...OLD, '.env': 'SEGREDO=1\n', 'app/tela.tsx': 'minha tela\n' })
    const before = fingerprint(dir)
    expect(await upgrade(dir, { dryRun: true }).run()).toBe('planned')
    expect(fingerprint(dir)).toBe(before)

    process.env.GIT_AUTHOR_NAME = process.env.GIT_COMMITTER_NAME = 'Dona'
    process.env.GIT_AUTHOR_EMAIL = process.env.GIT_COMMITTER_EMAIL = 'dona@exemplo.com'
    try {
      expect(await upgrade(dir).run()).toBe('done')
    } finally {
      for (const name of ['AUTHOR_NAME', 'COMMITTER_NAME', 'AUTHOR_EMAIL', 'COMMITTER_EMAIL'])
        delete process.env[`GIT_${name}`]
    }
    expect(read(dir, 'app/tela.tsx')).toBe('minha tela\n')
    expect(git(dir, 'ls-files', '.env')).toBe('')
    expect(git(dir, 'show', 'HEAD~1:core/utils/version.ts')).toContain('1.23.2')
  })

  // No Windows o Git vem com autocrlf=true, e o que ele guarda não é igual ao que está na pasta.
  it('fim de linha: o plano é o que acontece, com qualquer core.autocrlf e com arquivos do dono em CRLF', async () => {
    const config = join(tmpRoot, 'gitconfig')
    const before = process.env.GIT_CONFIG_GLOBAL
    process.env.GIT_CONFIG_GLOBAL = config
    const crlf = (files: Files) =>
      Object.fromEntries(Object.entries(files).map(([path, text]) => [path, text.replaceAll('\n', '\r\n')]))
    try {
      for (const autocrlf of ['true', 'false', 'input']) {
        writeFileSync(config, `[core]\nautocrlf = ${autocrlf}\n[user]\nname = Dona\nemail = dona@exemplo.com\n`)
        for (const [ending, convert] of [
          ['lf', (files: Files) => files],
          ['crlf', crlf],
        ] as const) {
          for (const history of ['sem Git', 'sem commit', 'com commit']) {
            const name = `autocrlf=${autocrlf}, arquivos em ${ending}, ${history}`
            const dir = join(tmpRoot, `fim-de-linha-${++count}`)
            write(dir, convert({ ...OLD, 'core/server.ts': `ajuste meu\n${lines()}`, 'app/minha.tsx': 'só\nminha\n' }))
            if (history !== 'sem Git') git(dir, 'init', '-q')
            if (history === 'com commit') commitAll(dir)
            const { run, output } = upgrade(dir)
            expect(await run(), name).toBe('done')
            expect(output.join('\n'), name).toContain('Arquivos: 6 mudam, 2 novos, 1 saem.')
            expect(git(dir, 'status', '--porcelain'), name).toBe('')
            expect(git(dir, 'diff', '--shortstat', 'HEAD~1', '--', 'core/server.ts'), name).toMatch(
              / 1 insertion\(\+\)$/,
            )
            expect(read(dir, 'core/server.ts'), name).toBe(`ajuste meu\n${lines('novo')}`)
            const mine = readFileSync(join(dir, 'app/minha.tsx'), 'utf-8')
            expect(mine, name).toBe(ending === 'crlf' ? 'só\r\nminha\r\n' : 'só\nminha\n')
          }
        }
      }
    } finally {
      if (before === undefined) delete process.env.GIT_CONFIG_GLOBAL
      else process.env.GIT_CONFIG_GLOBAL = before
    }
  }, 600_000) // 18 projetos atualizados, cada um com dezenas de comandos do Git

  it('projeto com CRLF muda só as linhas da versão nova', async () => {
    const crlf = Object.fromEntries(Object.entries(OLD).map(([path, text]) => [path, text.replaceAll('\n', '\r\n')]))
    const dir = project()
    git(dir, 'config', 'core.autocrlf', 'false')
    write(dir, { ...crlf, 'core/server.ts': `ajuste meu\n${lines()}`.replaceAll('\n', '\r\n') })
    commitAll(dir)
    expect(await upgrade(dir).run()).toBe('done')
    expect(readFileSync(join(dir, 'core/server.ts'), 'utf-8')).toBe(
      `ajuste meu\n${lines('novo')}`.replaceAll('\n', '\r\n'),
    )
    expect(git(dir, 'diff', '--numstat', 'main', '--', 'core/server.ts')).toMatch(/^1\t0\t/)
  })

  // Os pacotes antigos têm CRLF, e no Linux o Git guarda como está: uma linha acrescentada por um script vem com LF.
  it('arquivo com os dois fins de linha não é conflito', async () => {
    const crlf = Object.fromEntries(Object.entries(OLD).map(([path, text]) => [path, text.replaceAll('\n', '\r\n')]))
    const dir = project()
    git(dir, 'config', 'core.autocrlf', 'false')
    write(dir, { ...crlf, 'core/server.ts': `ajuste meu\n${crlf['core/server.ts']}` })
    commitAll(dir)
    expect(await upgrade(dir).run()).toBe('done')
    expect(read(dir, 'core/server.ts')).toBe(`ajuste meu\n${lines('novo')}`)
  })

  it('projeto numa subpasta de um repositório maior', async () => {
    const dir = project({ '../../LEIA.md': 'raiz\n', 'core/server.ts': `ajuste meu\n${lines()}` }, [], 'apps/loja')
    expect(await upgrade(dir).run()).toBe('done')
    expect(read(dir, 'core/server.ts')).toBe(`ajuste meu\n${lines('novo')}`)
    expect(
      git(dir, 'diff', '--name-only', 'main', '--', ':/')
        .split('\n')
        .every((path) => path.startsWith('apps/loja/')),
    ).toBe(true)
  })

  it('version.ts trocado pelo build antigo: descobre a versão pelos arquivos, e o número não vira conflito', async () => {
    const plugin = 'core/plugins/built-in/live-components/index.ts'
    const upload = 'core/client/hooks/useLiveUpload.ts'
    const seen: string[] = []
    const cases: [Files, string][] = [
      [{ [plugin]: 'x\n', [upload]: 'x\n' }, '1.20.1'],
      [{ [plugin]: 'x\n' }, '1.21.1'],
      [{ [plugin]: 'x\n', 'core/plugins/built-in/rsc/index.ts': 'x\n' }, '1.22.1'],
      [{ [plugin]: 'x\n', 'core/build/prerender.ts': 'x\n' }, '1.23.0'],
    ]
    for (const [files, version] of cases) {
      const old = { ...OLD, ...files, 'core/utils/version.ts': `export const FLUXSTACK_VERSION = '${version}'\n` }
      // 2.0.0 é a versão do app: sem os arquivos, pareceria mais nova que a do framework
      const dir = project({ ...files, 'core/utils/version.ts': "export const FLUXSTACK_VERSION = '2.0.0'\n" })
      const { run, output } = upgrade(dir, {
        createOld: (request) => {
          seen.push(request.version)
          write(request.path, old)
        },
      })
      expect(await run()).toBe('done')
      expect(output.join('\n')).toContain('--from')
      expect(read(dir, 'core/utils/version.ts')).toContain('1.24.0')
    }
    expect(seen).toEqual(cases.map(([, version]) => version))
  })

  it('arquivo gerado que o projeto guarda no Git não é conflito, e o que sobra de uma desistência não impede outra', async () => {
    const generated = 'core/server/live/auto-generated-components.ts'
    const dir = project({ [generated]: lines('sem o que apaguei') })
    const { run } = upgrade(dir, { createOld: ({ path }) => write(path, { ...OLD, [generated]: lines() }) })
    write(dir, { 'core/server/live/auto-generated-rooms.ts': 'do ensaio anterior\n' })
    expect(await run()).toBe('done')
    expect(existsSync(join(dir, generated))).toBe(false)
  })

  // Até a 1.26 as listas ficavam em core/. A de app/ é a que o `@fluxstack/live` escreve no dev.
  it.each([
    'core/server/live/auto-generated-components.ts',
    'core/server/live/auto-generated-rooms.ts',
    'app/server/live/auto-generated-components.ts',
  ])(
    '%s, gerada pela versão antiga e que o Git ignora, não fica para trás importando o que o dono apagou',
    async (list) => {
      const ignore = `node_modules/\n.env\n${list}\n`
      const dir = project({ '.gitignore': ignore, [list]: `import './Apagado'\n` })
      expect(await upgrade(dir).run()).toBe('done')
      expect(existsSync(join(dir, list))).toBe(false)
      expect(git(dir, 'status', '--porcelain')).toBe('')
    },
  )

  it.each([false, true])(
    'a mesma lista guardada no Git sai dele, e a árvore fica limpa (com conflito: %s)',
    async (conflict) => {
      const list = 'app/server/live/auto-generated-components.ts'
      const dir = project({ [list]: 'gerado\n', ...(conflict && { 'core/saiu.ts': lines('meu') }) })
      const { run, options } = upgrade(dir)
      expect(await run()).toBe(conflict ? 'conflicts' : 'done')
      if (conflict) {
        git(dir, 'rm', '-q', 'core/saiu.ts')
        expect(continueUpgrade(options)).toBe('done')
      }
      expect(existsSync(join(dir, list))).toBe(false)
      expect(git(dir, 'ls-files', list)).toBe('')
      expect(git(dir, 'status', '--porcelain')).toBe('')
    },
  )

  it('README reescrito pelo dono: fica o dele, sem conflito', async () => {
    const dir = project({ 'README.md': '# Minha loja\n' })
    const { run } = upgrade(dir, {
      createOld: ({ path }) => write(path, { ...OLD, 'README.md': '# App\n\nantigo\n' }),
      createNew: ({ path }) => write(path, { ...NEXT, 'README.md': '# App\n\nnovo\n' }),
    })
    expect(await run()).toBe('done')
    expect(read(dir, 'README.md')).toBe('# Minha loja\n')
  })

  it('arquivo novo que usa um exemplo apagado pelo dono não vem', async () => {
    const dir = project({}, ['app/demo.tsx'])
    const { run, output } = upgrade(dir, {
      createNew: ({ path }) =>
        write(path, {
          ...NEXT,
          'app/client/src/pages/demo.tsx': `import { Demo } from '../../../demo'\n`,
          'app/usa-a-pagina.ts': `export * from '@client/src/pages/demo'\n`,
          'tests/demo.test.ts': `import { Demo } from '@app/demo'\n`,
        }),
    })
    expect(await run()).toBe('done')
    expect(existsSync(join(dir, 'app/client/src/pages/demo.tsx'))).toBe(false)
    expect(existsSync(join(dir, 'app/usa-a-pagina.ts'))).toBe(false)
    expect(existsSync(join(dir, 'tests/demo.test.ts'))).toBe(false)
    expect(existsSync(join(dir, 'app/client/src/pages/preco.tsx'))).toBe(true)
    expect(output.join('\n')).toMatch(
      /usam um exemplo que você apagou:\n(?: {2}\S+\n)* {2}app\/client\/src\/pages\/demo\.tsx/,
    )
  })

  it('SPA sem RSC_ENABLED no .env: avisa também no fim', async () => {
    const dir = project({ '.env.example': 'PORT=3000\nRSC_ENABLED=false\n' })
    const { run, output } = upgrade(dir, {
      createOld: ({ path }) => write(path, { ...OLD, '.env.example': 'PORT=3000\nRSC_ENABLED=false\n' }),
      createNew: ({ path }) => write(path, { ...NEXT, '.env.example': 'PORT=3000\nRSC_ENABLED=false\nNOVA=1\n' }),
    })
    expect(await run()).toBe('done')
    const text = output.join('\n')
    expect(text.slice(text.indexOf('Aplicando'))).toContain('RSC_ENABLED=false no .env')
  })

  it('a lista gerada que o .gitignore antigo escondia não aparece para quem resolve os conflitos (#116)', async () => {
    const list = 'core/server/live/auto-generated-rooms.ts'
    const ignore = { '.gitignore': `node_modules/\n.env\n${list}\n` }
    const dir = project({ ...ignore, 'core/server.ts': lines('ajuste meu') })
    write(dir, { [list]: 'gerada\n' })
    const next = Object.fromEntries(Object.entries(NEXT).filter(([path]) => !path.startsWith('core/')))
    const { run } = upgrade(dir, {
      createOld: ({ path }) => write(path, { ...OLD, ...ignore }),
      createNew: ({ path }) => write(path, { ...next, 'package.json': JSON.stringify({ name: 'loja' }) }),
    })
    expect(await run()).toBe('conflicts')
    expect(git(dir, 'status', '--porcelain', '--', 'core').split('\n')).toContain('UD core/server.ts')
    expect(git(dir, 'status', '--porcelain')).not.toContain('??')
  })

  it('do core/ copiado para o pacote fluxstack, e do pacote para a versão seguinte: a versão vem do package.json (#116)', async () => {
    const pkg = (template: string) =>
      JSON.stringify({ name: 'loja', dependencies: { fluxstack: `~${template}` }, fluxstack: { template } })
    const model = (template: string, last: string): Files => ({
      ...Object.fromEntries(Object.entries(NEXT).filter(([path]) => !path.startsWith('core/'))),
      'package.json': pkg(template),
      'app/tela.tsx': lines(last),
    })
    const dir = project({ 'app/minha.tsx': 'só minha\n' })
    const first = upgrade(dir, {
      createNew: ({ path }) => write(path, model('1.27.0', 'da 1.27')),
      targetVersion: '1.27.0',
    })
    expect(await first.run()).toBe('done')
    expect(existsSync(join(dir, 'core'))).toBe(false)
    expect(JSON.parse(read(dir, 'package.json'))).toMatchObject(JSON.parse(pkg('1.27.0')))
    // Já aplicada: retomar só confere de novo
    expect(continueUpgrade(first.options)).toBe('done')
    git(dir, 'switch', '-q', 'main')
    git(dir, 'merge', '-q', 'fluxstack-upgrade-1.27.0')

    let from = ''
    const second = upgrade(dir, {
      createOld: ({ version, path }) => {
        from = version
        write(path, model('1.27.0', 'da 1.27'))
      },
      createNew: ({ path }) => write(path, model('1.28.0', 'da 1.28')),
      targetVersion: '1.28.0',
    })
    expect(await second.run()).toBe('done')
    expect(from).toBe('1.27.0')
    expect(read(dir, 'app/tela.tsx')).toBe(lines('da 1.28'))
    expect(JSON.parse(read(dir, 'package.json'))).toMatchObject(JSON.parse(pkg('1.28.0')))
  })

  describe('o core/ sai do projeto, e o framework vem do pacote (#116)', () => {
    const pkg = (template: string, extra: object = {}) =>
      JSON.stringify({ name: 'loja', dependencies: { fluxstack: `~${template}`, ...extra }, fluxstack: { template } })
    const noCore = Object.fromEntries(Object.entries(NEXT).filter(([path]) => !path.startsWith('core/')))
    const model = (template = '1.27.0', files: Files = {}): Files => ({
      ...noCore,
      '.gitignore': 'node_modules/\n.env\n.fluxstack/\n',
      'package.json': pkg(template),
      ...files,
    })
    const ignore = 'node_modules/\n.env\n*.log\ncore/server/live/auto-generated-rooms.ts\n'
    const old = { ...OLD, '.gitignore': ignore }
    const leave = (dir: string, extra: Partial<UpgradeOptions> = {}) =>
      upgrade(dir, {
        createOld: ({ path }) => write(path, old),
        createNew: ({ path }) => write(path, model()),
        targetVersion: '1.27.0',
        ...extra,
      })
    const undo = (dir: string, output: string[]) => {
      const from = output.lastIndexOf('Para desistir e voltar a como estava:') + 1
      for (const line of output.slice(from).filter((line) => line.startsWith('  git '))) {
        git(dir, ...line.trim().split(' ').slice(1))
      }
    }

    it('sem nada mudado em core/: a pasta some, com o que o Git não guardava, e desistir traz tudo de volta', async () => {
      const dir = project({ '.gitignore': ignore, 'app/minha.tsx': 'só minha\n' })
      const leftovers = {
        'core/server/live/auto-generated-rooms.ts': 'lista da 1.23\n',
        'core/anotações minhas.log': 'do dono\n',
      }
      write(dir, { ...leftovers, 'core/node_modules/x/index.js': 'x' })
      mkdirSync(join(dir, 'core/vazia/vazia'), { recursive: true })
      const before = git(dir, 'rev-parse', 'HEAD')
      const { run, output } = leave(dir)
      expect(await run()).toBe('done')
      expect(existsSync(join(dir, 'core'))).toBe(false)
      expect(git(dir, 'status', '--porcelain')).toBe('')
      const text = output.join('\n')
      expect(text).toContain('O framework sai da pasta core/ e passa a vir do pacote fluxstack')
      expect(text).toContain('fora do Git, e saíram com a pasta: core/anotações minhas.log')
      expect(text).not.toContain('Falta você fazer')
      expect(text).toContain('chega com bun update fluxstack')
      expect(text).toContain('na 1.28, por exemplo')

      undo(dir, output)
      expect(git(dir, 'rev-parse', 'HEAD')).toBe(before)
      expect(git(dir, 'status', '--porcelain')).toBe('')
      expect(read(dir, 'core/server.ts')).toBe(lines())
      for (const [path, content] of Object.entries(leftovers)) expect(read(dir, path)).toBe(content)
      expect(() => git(dir, 'config', '--get-regexp', 'fluxstack')).toThrow()
    })

    it('arquivo de core/ mudado: diz para apagar, com o comando, e para onde a mudança vai', async () => {
      const dir = project({
        '.gitignore': ignore,
        'core/server.ts': lines('ajuste meu'),
        'core/saiu.ts': lines('outro'),
      })
      const rehearsal = leave(dir, { dryRun: true })
      expect(await rehearsal.run()).toBe('planned')
      expect(rehearsal.output.join('\n')).toContain('git rm core/saiu.ts core/server.ts')
      expect(rehearsal.output.join('\n')).toContain('D core/ (')

      const { run, output, options } = leave(dir)
      expect(await run()).toBe('conflicts')
      const text = output.join('\n')
      expect(text).toContain('core/server.ts (você mudou, a versão nova apagou)')
      expect(text).toContain('um plugin, uma opção do .env ou, em último caso, bun patch fluxstack')
      expect(text).not.toContain('refaça-a no arquivo que ficou no lugar')
      const [, see = ''] = /^ {4}git (diff \S+ main -- core)$/m.exec(text) ?? []
      expect(git(dir, ...see.split(' '))).toContain('+ajuste meu')
      const [, remove = ''] = /^ {4}git (rm .+)$/m.exec(text) ?? []
      git(dir, ...remove.split(' '))
      output.length = 0
      expect(continueUpgrade(options)).toBe('done')
      expect(existsSync(join(dir, 'core'))).toBe(false)
      expect(output.join('\n')).toContain('Pronto no branch')

      // Desistir no meio também traz a pasta de volta, com a mudança
      git(dir, 'switch', '-q', 'main')
      git(dir, 'branch', '-qD', 'fluxstack-upgrade-1.27.0')
      const again = leave(dir)
      expect(await again.run()).toBe('conflicts')
      undo(dir, again.output)
      expect(read(dir, 'core/server.ts')).toBe(lines('ajuste meu'))
      expect(git(dir, 'status', '--porcelain')).toBe('')
    })

    it('arquivo de core/ com os dois fins de linha, que o dono não mudou, sai sem conflito', async () => {
      const mixed = lines().replace('dois\n', 'dois\r\n')
      const dir = project({ '.gitignore': ignore, 'core/server.ts': 'x\n' })
      git(dir, 'config', 'core.autocrlf', 'false')
      write(dir, { 'core/server.ts': mixed })
      commitAll(dir)
      const { run } = leave(dir, { createOld: ({ path }) => write(path, { ...old, 'core/server.ts': mixed }) })
      expect(await run()).toBe('done')
      expect(existsSync(join(dir, 'core'))).toBe(false)
    })

    it('projeto numa subpasta de um repositório maior: a pasta sai e volta do mesmo jeito', async () => {
      const dir = project({ '.gitignore': ignore, '../../core/server.ts': 'do vizinho\n' }, [], 'apps/loja')
      write(dir, { 'core/rascunho.log': 'do dono\n' })
      const { run, output } = leave(dir)
      expect(await run()).toBe('done')
      expect(existsSync(join(dir, 'core'))).toBe(false)
      expect(read(dir, '../../core/server.ts')).toBe('do vizinho\n')
      undo(dir, output)
      expect(read(dir, 'core/rascunho.log')).toBe('do dono\n')
      expect(read(dir, 'core/server.ts')).toBe(lines())
      expect(git(dir, 'status', '--porcelain')).toBe('')
    })

    it('o que um arquivo de core/ mudado importa não é usado pelo dono: a dependência sai do package.json', async () => {
      const deps = (dependencies: object) => JSON.stringify({ name: 'loja', dependencies })
      const before = { 'package.json': deps({ winston: '^3.0.0', chalk: '^5.0.0' }) }
      const dir = project({
        ...before,
        '.gitignore': ignore,
        'core/server.ts': lines("import 'winston'"),
        'app/meu.ts': "import 'chalk'\n",
      })
      const { run, output } = leave(dir, { createOld: ({ path }) => write(path, { ...old, ...before }) })
      expect(await run()).toBe('conflicts')
      expect(JSON.parse(read(dir, 'package.json')).dependencies).toEqual({ chalk: '^5.0.0', fluxstack: '~1.27.0' })
      expect(output.join('\n')).not.toContain('winston')
    })

    it('arquivo que o dono criou em core/, ou que manteve, é pendência; e o import pelo caminho também', async () => {
      const dir = project({
        '.gitignore': ignore,
        'core/plugins/meu.ts': 'meu\n',
        'app/usa.ts': "import { x } from '../core/server'\n",
      })
      const rehearsal = leave(dir, { dryRun: true })
      await rehearsal.run()
      const { run, output } = leave(dir)
      expect(await run()).toBe('done')
      for (const text of [rehearsal.output.join('\n'), output.join('\n')]) {
        expect(text).toContain('  core/plugins/meu.ts')
        expect(text).toContain(
          "  app/usa.ts:1  import { x } from '../core/server'\n    import { x } from '@core/server'",
        )
      }
      expect(read(dir, 'core/plugins/meu.ts')).toBe('meu\n')
      expect(read(dir, 'app/usa.ts')).toContain('../core/server')
    })

    it('migrado e aceito: outro upgrade não tem o que fazer e manda para o bun update', async () => {
      const dir = project({ '.gitignore': ignore })
      await leave(dir).run()
      git(dir, 'switch', '-q', 'main')
      git(dir, 'merge', '-q', 'fluxstack-upgrade-1.27.0')
      git(dir, 'branch', '-qd', 'fluxstack-upgrade-1.27.0')
      const same = leave(dir)
      expect(await same.run()).toBe('current')
      expect(same.output.join('\n')).toContain('O projeto já está na 1.27.0')
      expect(same.output.join('\n')).toContain('chega com bun update fluxstack')

      // Uma correção não muda o modelo: nem branch novo há
      const next = (files: Files = {}) =>
        leave(dir, {
          targetVersion: '1.27.1',
          createOld: ({ path }) => write(path, model()),
          createNew: ({ path }) => write(path, model('1.27.1', files)),
        })
      const fix = next()
      expect(await fix.run()).toBe('current')
      expect(fix.output.join('\n')).toContain('Os arquivos do projeto são os mesmos na 1.27.0 e na 1.27.1')
      expect(git(dir, 'branch', '--format=%(refname:short)')).toBe('main')
      expect(await next({ 'app/tela.tsx': lines('corrigida') }).run()).toBe('done')
      // A pasta core/ criada depois de migrar é do dono
      expect(read(dir, 'app/tela.tsx')).toBe(lines('corrigida'))
    })

    it('com o gerador de verdade, o modelo de uma correção é o mesmo: não há branch só para trocar o número', async () => {
      const create = async (version: string, path: string) => {
        vi.resetModules()
        vi.doMock('@core/utils/version', () => ({ FLUXSTACK_VERSION: version }))
        const { createProject } = await import('@core/templates/create-project')
        await createProject({ projectName: basename(path), cwd: dirname(path), install: false, git: false })
        vi.doUnmock('@core/utils/version')
      }
      const dir = join(tmpRoot, 'de-verdade', 'loja')
      await create('1.27.0', dir)
      git(dir, 'init', '-q', '-b', 'main')
      git(dir, 'config', 'user.name', 'Dona')
      git(dir, 'config', 'user.email', 'dona@exemplo.com')
      commitAll(dir)
      const { run, output } = upgrade(dir, {
        createOld: ({ version, path }) => create(version, path),
        createNew: ({ version, path }) => create(version, path),
        targetVersion: '1.27.1',
      })
      const status = await run()
      expect(output.join('\n')).toContain('Os arquivos do projeto são os mesmos na 1.27.0 e na 1.27.1. Nada a fazer')
      expect(status).toBe('current')
      expect(git(dir, 'branch', '--format=%(refname:short)')).toBe('main')
    })

    describe('a mudança guardada com bun patch só vale para a versão em que foi feita', () => {
      const withPatch = (template: string, ...patched: string[]) =>
        JSON.stringify({
          ...JSON.parse(pkg(template)),
          patchedDependencies: Object.fromEntries(
            patched.map((version) => [`fluxstack@${version}`, `patches/fluxstack@${version}.patch`]),
          ),
        })
      const files = Object.keys(OLD).filter((path) => path.startsWith('core/'))
      const patchedProject = () =>
        project(
          { ...model(), 'package.json': withPatch('1.27.0', '1.27.0'), 'patches/fluxstack@1.27.0.patch': 'x\n' },
          files,
        )
      const to = (dir: string, version: string, changed: Files = {}, extra: Partial<UpgradeOptions> = {}) =>
        leave(dir, {
          createOld: ({ path }) => write(path, model()),
          createNew: ({ path }) => write(path, model(version, changed)),
          targetVersion: version,
          ...extra,
        })

      it.each(['1.28.0', '1.27.1'])(
        'o upgrade para a %s diz que ela ficou de fora e como refazê-la',
        async (version) => {
          const dir = patchedProject()
          const tela = { 'app/tela.tsx': lines('nova') }
          const plan = to(dir, version, tela, { dryRun: true })
          expect(await plan.run()).toBe('planned')
          const { run, output, options } = to(dir, version, tela)
          expect(await run()).toBe('done')
          for (const text of [plan.output.join('\n'), output.join('\n')]) {
            expect(text).toContain(`fica de fora na ${version}`)
            expect(text).toContain('git apply --directory=node_modules/fluxstack patches/fluxstack@1.27.0.patch')
          }
          expect(output.join('\n')).toContain('Falta você fazer')
          expect(output.join('\n')).not.toContain('Pronto no branch')

          // Refeita, a pendência some
          write(dir, { 'package.json': withPatch(version, version) })
          commitAll(dir)
          output.length = 0
          expect(continueUpgrade(options)).toBe('done')
          expect(output.join('\n')).toContain('Pronto no branch')
        },
      )

      it('num repositório maior, o git apply leva o caminho desde a raiz: sem ele, não aplica nada nem avisa', async () => {
        const dir = project(
          {
            ...model(),
            'package.json': withPatch('1.27.0', '1.27.0'),
            'patches/fluxstack@1.27.0.patch':
              'diff --git a/x.ts b/x.ts\n--- a/x.ts\n+++ b/x.ts\n@@ -1 +1 @@\n-antes\n+depois\n',
          },
          files,
          'apps/loja',
        )
        const { run, output } = to(dir, '1.28.0', { 'app/tela.tsx': lines('nova') })
        expect(await run()).toBe('done')
        write(dir, { 'node_modules/fluxstack/x.ts': 'antes\n' })
        const command = output.find((line) => line.includes('git apply')) ?? ''
        git(dir, ...command.trim().split(' ').slice(1))
        expect(read(dir, 'node_modules/fluxstack/x.ts')).toBe('depois\n')
      })

      it('sem mudança no modelo, diz que o bun update não passa dela e como atualizar', async () => {
        const dir = patchedProject()
        const { run, output } = to(dir, '1.27.1')
        expect(await run()).toBe('current')
        const text = output.join('\n')
        expect(text).toContain('o bun update fluxstack não sai da 1.27.0')
        expect(text).toContain('apague a linha "fluxstack@1.27.0" de patchedDependencies')
        expect(text).not.toContain('chega com bun update fluxstack')
      })
    })

    it('sem a versão do modelo no package.json, o upgrade a escreve, e a pasta core/ do dono fica', async () => {
      const own = JSON.stringify({ name: 'loja', dependencies: { fluxstack: '~1.27.0' } })
      const dir = project(
        { ...model(), 'package.json': own, 'core/regras.ts': 'regra\n' },
        Object.keys(OLD).filter((path) => path.startsWith('core/')),
      )
      const { run, output, options } = leave(dir, {
        createOld: ({ path }) => write(path, model()),
        createNew: ({ path }) => write(path, model('1.28.0', { 'app/tela.tsx': lines('1.28') })),
        targetVersion: '1.28.0',
      })
      expect(await run()).toBe('done')
      expect(JSON.parse(read(dir, 'package.json')).fluxstack).toEqual({ template: '1.28.0' })
      expect(output.join('\n')).not.toContain('sai da pasta core/')
      expect(output.join('\n')).not.toContain('Falta você fazer')
      expect(continueUpgrade(options)).toBe('done')
    })

    it('uma pasta core/ que o dono criou depois de migrar é dele: o upgrade seguinte não a toca nem a aponta', async () => {
      const dir = project(
        model('1.27.0', { 'core/server/regras.ts': 'regra\n', 'app/usa.ts': "import '../core/server/regras'\n" }),
        Object.keys(OLD).filter((path) => path.startsWith('core/')),
      )
      write(dir, { 'core/server/rascunho.log': 'x\n' })
      git(dir, 'config', 'core.excludesFile', join(dir, '.git/info/exclude'))
      write(dir, { '.git/info/exclude': '*.log\n' })
      const { run, output } = leave(dir, {
        createOld: ({ path }) => write(path, model()),
        createNew: ({ path }) => write(path, model('1.28.0', { 'app/tela.tsx': lines('1.28') })),
        targetVersion: '1.28.0',
      })
      expect(await run()).toBe('done')
      expect(read(dir, 'core/server/rascunho.log')).toBe('x\n')
      expect(output.join('\n')).not.toContain('Falta você fazer')
    })

    it.each([
      ['instalado', { 'node_modules/fluxstack/package.json': '{ "version": "1.27.2" }' }, '1.27.2'],
      ['só no package.json', {}, '1.27.0'],
    ])('sem a versão do modelo no package.json, vale a do pacote %s', async (_onde, installed, version) => {
      const dir = project(
        { 'package.json': JSON.stringify({ name: 'loja', dependencies: { fluxstack: '~1.27.0' } }) },
        Object.keys(OLD).filter((path) => path.startsWith('core/')),
      )
      write(dir, installed)
      const { run, output } = leave(dir)
      expect(await run()).toBe('current')
      expect(output.join('\n')).toContain(`O projeto já está na ${version}`)
    })

    it('rota colada no import que saiu, e grupo colado no que saiu: o upgrade junta sozinho', async () => {
      const routes = 'app/server/routes/index.ts'
      const swagger = 'config/system/swagger.config.ts'
      const routesOf = (...names: string[]) =>
        `${names.map((name) => `import { ${name} } from './${name}'\n`).join('')}\nexport const routes = new Elysia()\n  .use(health)\n`
      const tags = (...names: string[]) =>
        `export const swaggerTags = [\n${names.map((name) => `  { name: '${name}', description: 'x' },\n`).join('')}]\n`
      const dir = project({
        [routes]: routesOf('health', 'pluginClientHooks', 'recados'),
        [swagger]: tags('Health', 'Plugins', 'Recados'),
      })
      const { run } = leave(dir, {
        createOld: ({ path }) =>
          write(path, {
            ...OLD,
            [routes]: routesOf('health', 'pluginClientHooks'),
            [swagger]: tags('Health', 'Plugins'),
          }),
        createNew: ({ path }) =>
          write(path, model('1.27.0', { [routes]: routesOf('health'), [swagger]: tags('Health') })),
      })
      expect(await run()).toBe('done')
      expect(read(dir, routes)).toBe(routesOf('health', 'recados'))
      expect(read(dir, swagger)).toBe(tags('Health', 'Recados'))
    })

    it('os mesmos arquivos, quando a mudança do dono não se junta sozinha: a tela diz o que apagar', async () => {
      const routes = 'app/server/routes/index.ts'
      const swagger = 'config/system/swagger.config.ts'
      const hooks = "import { pluginClientHooks } from '@core/server/plugin-client-hooks'\n"
      const group = "  { name: 'Plugins', description: 'x' },\n"
      const dir = project({
        [routes]: `um\n${hooks}if (x) {\ndois\n`,
        [swagger]: `um\n${group}  {\n    name: 'Recados',\n  },\ndois\n`,
      })
      const { run, output } = leave(dir, {
        createOld: ({ path }) =>
          write(path, { ...OLD, [routes]: `um\n${hooks}dois\n`, [swagger]: `um\n${group}dois\n` }),
        createNew: ({ path }) => write(path, model('1.27.0', { [routes]: 'um\ndois\n', [swagger]: 'um\ndois\n' })),
      })
      expect(await run()).toBe('conflicts')
      expect(output.join('\n')).toContain('apague dele só o que cita pluginClientHooks')
      expect(output.join('\n')).toContain("apague dele só o grupo 'Plugins'")
    })

    it('testes do dono no Vitest: o vitest.config.ts do modelo antigo passa a achar @core no pacote', async () => {
      const config = (test: string) =>
        `export default {\n  plugins: [],\n  resolve: {\n    alias: {\n      '@core/': folder('core'),\n      '@app/': folder('app'),\n    },\n  },\n  test: { ${test} },\n}\n`
      const dir = project({
        'vitest.config.ts': config("include: ['tests'], setupFiles: ['meu']"),
        'tests/meu.test.ts': "import { it } from 'vitest'\n",
      })
      const { run } = leave(dir, {
        createOld: ({ path }) => write(path, { ...OLD, 'vitest.config.ts': config("include: ['tests']") }),
      })
      expect(await run()).toBe('done')
      const text = read(dir, 'vitest.config.ts')
      expect(text).toContain("'@core/': folder('node_modules/fluxstack'),")
      expect(text).toContain("'@/core/': folder('node_modules/fluxstack'),")
      expect(text).toContain('ssr: { noExternal: [/node_modules[\\\\/]fluxstack/] },\n  resolve: {')
      expect(text).toContain("setupFiles: ['meu']")
    })
  })

  it('pasta que não é projeto, versão antiga demais e versão mais nova', async () => {
    const empty = join(tmpRoot, 'vazia')
    mkdirSync(empty)
    await expect(upgrade(empty).run()).rejects.toThrow('não há um projeto FluxStack')
    const dir = project()
    await expect(upgrade(dir, { from: '1.10.0' }).run()).rejects.toThrow('1.20.0')
    expect(await upgrade(dir, { targetVersion: '1.23.0' }).run()).toBe('current')
  })
})

describe('notas do CHANGELOG', () => {
  const changelog = `## [Unreleased]
### Mudanças que pedem atenção ao atualizar
- ainda não
## [1.24.0]
### Mudanças que pedem atenção ao atualizar
- **Porta:** mudou na 1.24.0 e no .env. O resto não aparece.
### Outras
- outra
## [1.23.2]
### Mudanças que pedem atenção ao atualizar
- já tinha`

  it('só as que pedem atenção, entre as duas versões', () => {
    expect(attentionNotes(changelog, '1.23.2', '1.24.0', 'ssr')).toEqual(['Porta: mudou na 1.24.0 e no .env.'])
    expect(attentionNotes(changelog, '1.23.0', '1.24.0', 'ssr')).toHaveLength(2)
  })

  it('a linha que só vale num modo não aparece no outro', () => {
    const marked = `## [1.24.0]
### Mudanças que pedem atenção ao atualizar
- (páginas no servidor) Duas páginas no mesmo endereço param o build. Antes, não.
- (SPA) Rota que não existe responde 404.
- (opcional) Vale para todos.`
    const all = '(opcional) Vale para todos.'
    expect(attentionNotes(marked, '1.23.0', '1.24.0', 'ssr')).toEqual([
      'Duas páginas no mesmo endereço param o build.',
      all,
    ])
    expect(attentionNotes(marked, '1.23.0', '1.24.0', 'spa')).toEqual(['Rota que não existe responde 404.', all])
  })

  it('compara versões como números', () => {
    expect(compareVersions('1.9.1', '1.24.0')).toBeLessThan(0)
  })
})
