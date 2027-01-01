// O que saiu na 1.27.0 e o projeto ainda usa: o `upgrade` aponta o arquivo e a linha (#173).
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { dirname, join } from 'path'
import { afterAll, describe, expect, it } from 'vitest'
import {
  corePathsPending,
  corePending,
  scriptsPending,
  textCodePending,
  usesPending,
} from '@core/templates/upgrade-pending'

const tmpRoot = mkdtempSync(join(tmpdir(), 'fluxstack-pendencias-'))
afterAll(() => rmSync(tmpRoot, { recursive: true, force: true, maxRetries: 5 }))

let count = 0
function project(files: Record<string, string>): string {
  const root = join(tmpRoot, `projeto-${++count}`)
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true })
    writeFileSync(join(root, path), content)
  }
  return root
}

const pkg = (scripts: Record<string, string>, extra: object = {}) =>
  JSON.stringify({ name: 'loja', ...extra, scripts }, null, 2)

const OLD_SCRIPTS =
  'Scripts seus que chamam o que saiu: make:component, ou um arquivo de core/ pelo caminho. Troque por:'

describe('scriptsPending: scripts que chamam make:component ou core/', () => {
  it('cada script, com a linha do package.json e como ele fica', () => {
    const root = project({
      'package.json': pkg({
        dev: 'flux dev',
        'make:live': 'flux make:live',
        placar: 'bun run make:component Placar',
        'gera:tudo': 'bun run cli make:component Lista --type=counter && bun run lint',
      }),
    })
    expect(scriptsPending(root)).toEqual([
      OLD_SCRIPTS,
      '  package.json:6  "placar": "bun run make:component Placar"',
      '    "placar": "bun run make:live Placar"',
      '  package.json:7  "gera:tudo": "bun run cli make:component Lista --type=counter && bun run lint"',
      '    "gera:tudo": "bun run cli make:live Lista --type=counter && bun run lint"',
    ])
  })

  it('só o comando conta: o nome do script, outro campo e um nome parecido não', () => {
    const scripts = {
      'make:component': 'bun run cli generate component',
      telas: 'bun run cli make:components',
      placar: 'bun run make:live Placar',
    }
    const root = project({ 'package.json': pkg(scripts, { description: 'criado com make:component' }) })
    expect(scriptsPending(root)).toEqual([])
  })

  it('o script make:component que o dono mudou continua lá, e é apontado', () => {
    const root = project({
      'package.json': pkg({ 'make:component': 'bun run core/cli/index.ts make:component --type=counter' }),
    })
    expect(scriptsPending(root)).toEqual([
      OLD_SCRIPTS,
      '  package.json:4  "make:component": "bun run core/cli/index.ts make:component --type=counter"',
      '    "make:component": "flux make:live --type=counter"',
    ])
  })

  it('arquivo de core/ pelo caminho: a CLI vira flux, outro vira o do pacote; a pasta core/ do dono, não (#116)', () => {
    const scripts = {
      dev: 'PORT=4000 bun run core/cli/index.ts dev',
      vigia: 'bun --watch ./core/cli/index.ts dev',
      regras: 'bun core/server/regras.ts',
      pacote: 'bun node_modules/fluxstack/cli/index.ts && bun ../outro/core/cli/index.ts',
    }
    const root = project({ 'package.json': pkg(scripts), 'core/server/regras.ts': 'meu' })
    expect(scriptsPending(root)).toEqual([
      OLD_SCRIPTS,
      '  package.json:4  "dev": "PORT=4000 bun run core/cli/index.ts dev"',
      '    "dev": "PORT=4000 flux dev"',
      '  package.json:5  "vigia": "bun --watch ./core/cli/index.ts dev"',
      '    "vigia": "bun --watch node_modules/fluxstack/cli/index.ts dev"',
    ])
  })

  it('package.json numa linha só, com CRLF, sem scripts ou ilegível: acha, ou não diz nada', () => {
    const scripts = { placar: 'bun run make:component Placar' }
    const oneLine = project({ 'package.json': JSON.stringify({ name: 'loja', scripts }) })
    expect(scriptsPending(oneLine)[1]).toBe('  package.json:1  "placar": "bun run make:component Placar"')
    const crlf = project({ 'package.json': pkg(scripts).replaceAll('\n', '\r\n') })
    expect(scriptsPending(crlf)[1]).toBe('  package.json:4  "placar": "bun run make:component Placar"')
    expect(scriptsPending(project({ 'package.json': '{ "name": "loja" }' }))).toEqual([])
    expect(scriptsPending(project({ 'package.json': '{ quebrado' }))).toEqual([])
    expect(scriptsPending(project({ 'README.md': 'sem package.json' }))).toEqual([])
  })
})

describe('corePathsPending: linhas que citam core/ pelo caminho (#116)', () => {
  const pending = (files: Record<string, string>) => corePathsPending(project(files), Object.keys(files))

  it('import relativo, CI e imagem: o arquivo, a linha e como ela fica', () => {
    expect(
      pending({
        'config/loja.config.ts': "import { config } from '../core/config/define'\n",
        'app/server/loja.ts': "// '../../core/utils/x' é antigo\nimport { x } from '../../core/utils/x'\n",
        '.github/workflows/ci.yml': 'steps:\n  - run: bun core/cli/index.ts build\n',
        Dockerfile: 'COPY core ./core\nCOPY app ./app\n',
      }).slice(1),
    ).toEqual([
      "  config/loja.config.ts:1  import { config } from '../core/config/define'",
      "    import { config } from 'fluxstack/config/define'",
      "  app/server/loja.ts:2  import { x } from '../../core/utils/x'",
      "    import { x } from '@core/utils/x'",
      '  .github/workflows/ci.yml:2  - run: bun core/cli/index.ts build',
      '    - run: bun node_modules/fluxstack/cli/index.ts build',
      '  Dockerfile:1  COPY core ./core',
      '    (apague: a pasta não existe mais)',
    ])
  })

  it('apelido, pasta do dono com o mesmo nome, e o que já aponta para o pacote não contam', () => {
    expect(
      pending({
        'app/a.ts': "import '@core/utils/x'\nimport '@/core/client'\nimport './core/utils/y'\n",
        'app/core/utils/y.ts': 'meu',
        'vite.config.ts': "import 'fluxstack/build/vite-plugins'\nresolve(monorepo, 'core/src/index.ts')\n",
        'README.md': 'veja core/utils/x.ts',
        'package.json': '{ "scripts": { "x": "bun core/cli/index.ts" } }',
      }),
    ).toEqual([])
  })
})

describe('corePending e usesPending', () => {
  it('o que ficou em core/ é listado, com o destino; sem nada lá, não diz nada', () => {
    const lines = corePending(['core/plugins/meu.ts'])
    expect(lines).toContain('  core/plugins/meu.ts')
    expect(lines.join('\n')).toContain('bun patch fluxstack')
    expect(corePending([])).toEqual([])
  })

  it('o .use(...) do dono que sumiu é apontado; o comentado também sumiu; o que ficou, não', () => {
    const root = project({ 'app/server/index.ts': 'app\n  .use(swagger)\n  .use(loja)\n  // .use(avisos)\n' })
    const used = ['loja', 'avisos', 'analytics'].map((name) => `app/server/index.ts:${name}`)
    expect(usesPending(root, used).slice(1)).toEqual([
      '  app/server/index.ts: .use(avisos)',
      '  app/server/index.ts: .use(analytics)',
    ])
    expect(usesPending(root, used.slice(0, 1))).toEqual([])
  })
})

describe('textCodePending: plugins que mandam código para o navegador como texto', () => {
  const plugin = [
    'export default {',
    "  name: 'avisos',",
    '  /** Antes: use `context.clientHooks.register()` no setup. */',
    '  setup: (context) => {',
    "    // context.clientHooks.register('onEdenInit', 'velho()')",
    "    context.clientHooks.register('onEdenInit', 'window.avisos = true')",
    '    context.clientHooks',
    "      ?.register('onLiveConnect', 'ligou()')",
    '  },',
    '}',
  ].join('\n')

  it('cada chamada em plugins/ e em app/server, com arquivo e linha; comentário e node_modules não contam', () => {
    const root = project({
      'plugins/avisos/index.ts': plugin,
      'plugins/avisos/client/index.ts': '/**\n * use `context.clientHooks.register()` from within setup()\n */\n',
      'plugins/avisos/node_modules/outro/index.js': "clientHooks.register('a', 'b')\n",
      'plugins/avisos/dist/index.js': "clientHooks.register('a', 'b')\n",
      'app/server/plugins/metricas.ts':
        "export const metricas = {\r\n  name: 'metricas',\r\n  setup: ({ clientHooks }) => clientHooks.register('onEdenInit', codigo),\r\n}\r\n",
      'app/client/src/pages/index.tsx': "// clientHooks.register('x', 'y') num texto da tela não é plugin\n",
      'plugins/rede.ts':
        "await fetch('https://exemplo.com/a.js').then(async (r) => clientHooks.register('onEdenInit', await r.text()))\n",
    })
    expect(textCodePending(root)).toEqual([
      'Código de plugin mandado para o navegador como texto (clientHooks.register) não chega mais lá, e o servidor diz',
      'isso a cada vez que liga. O que cada chamada mandava vira uma função de um módulo do plugin, que o projeto importa:',
      "  app/server/plugins/metricas.ts:3  setup: ({ clientHooks }) => clientHooks.register('onEdenInit', codigo),",
      "  plugins/avisos/index.ts:6  context.clientHooks.register('onEdenInit', 'window.avisos = true')",
      '  plugins/avisos/index.ts:7  context.clientHooks',
      "  plugins/rede.ts:1  await fetch('https://exemplo.com/a.js').then(async (r) => clientHooks.register('onEdenInit', await …",
      "  Apague a chamada, exporte a função de plugins/<nome>/client e chame-a de um arquivo 'use client' usado em",
      '  app/client/src/pages/_layout.tsx (com RSC_ENABLED=false, importe-a em app/client/src/main.tsx).',
      '  Guia: https://github.com/FluxStackCore/FluxStack/blob/main/LLMD/resources/plugins-external.md#browser-code',
    ])
  })

  it('apelido, desestruturação e chamada opcional também contam; só o tipo ou o comentário, não', () => {
    const root = project({
      'plugins/a.ts': "const hooks = context.clientHooks\nhooks.register('onEdenInit', codigo)\n",
      'plugins/b.ts':
        'export const setup = ({ logger, clientHooks }) => {\n  const { register } = clientHooks\n  register(a, b)\n}\n',
      'plugins/c.ts': 'context.clientHooks!.register(a, b)\ncontext.clientHooks?.register?.(a, b)\n',
      'plugins/d.ts': 'const clientHooks = context.clientHooks\nif (clientHooks) clientHooks.register(a, b)\n',
      'plugins/e.ts':
        'interface Contexto {\n  clientHooks: PluginClientHooksAPI\n}\n/**\n * register client-side hooks via context.clientHooks,\n */\n',
    })
    expect(textCodePending(root).filter((line) => line.startsWith('  plugins/'))).toEqual([
      '  plugins/a.ts:1  const hooks = context.clientHooks',
      '  plugins/b.ts:1  export const setup = ({ logger, clientHooks }) => {',
      '  plugins/b.ts:2  const { register } = clientHooks',
      '  plugins/c.ts:1  context.clientHooks!.register(a, b)',
      '  plugins/c.ts:2  context.clientHooks?.register?.(a, b)',
      '  plugins/d.ts:2  if (clientHooks) clientHooks.register(a, b)',
    ])
  })

  const listed = (files: Record<string, string>) =>
    textCodePending(project(files)).filter((line) => /^ {2}\S+:\d+ {2}/.test(line))

  it.each([
    ['desestruturado com outro nome', 'setup({ clientHooks: hooks }: any) {'],
    ['desestruturado até o register', 'const { clientHooks: { register } } = context'],
    ['entre colchetes', "context['clientHooks'].register(a, b)"],
    ['entre colchetes, para outro nome', "const hooks = context?.['clientHooks']"],
    ['depois de um comentário', '/* avisa */ context.clientHooks.register(a, b)'],
    ['depois de um texto com barras', "const url = '//cdn.x/a.js'; context.clientHooks.register(a, url)"],
    ['depois de uma expressão regular com aspas', 'const ok = /[\'"`/*]/.test(x); context.clientHooks.register(a, b)'],
    ['depois de uma divisão', "const meio = total / 2; context.clientHooks.register(a, '/')"],
    ['dentro de um texto com crase', '`a ${ { b: `}` }.b } ${context.clientHooks.register(a, b)} c`'],
    ['depois de um texto com crase', 'const t = `a ${b} // c`; context.clientHooks.register(a, b)'],
  ])('acha a chamada %s', (_, line) => {
    expect(listed({ 'plugins/p.ts': `/*\n aspas ' soltas\n*/\n${line}\n` })).toEqual([`  plugins/p.ts:4  ${line}`])
  })

  it.each([
    ['comentário de bloco sem asterisco', "/*\n antes: c.clientHooks.register('onEdenInit', 'x()')\n*/\n"],
    ['texto', "console.log('clientHooks.register saiu', `use ${nome}, e não clientHooks.register`)\n"],
    ['tipo', "type A = { clientHooks: any }\ntype B = PluginContext['clientHooks']\n"],
    ['lista de nomes', "const campos = ['clientHooks']\n"],
  ])('não acusa quem só cita: %s', (_, code) => {
    expect(listed({ 'plugins/p.ts': code })).toEqual([])
  })

  it('procura também no resto de app/ e em config/, mas não nas telas', () => {
    const call = 'context.clientHooks.register(a, b)\n'
    expect(
      listed({ 'app/plugins/a.ts': call, 'config/b.ts': call, 'app/client/src/pages/index.tsx': `<p>${call}</p>` }),
    ).toEqual([
      '  app/plugins/a.ts:1  context.clientHooks.register(a, b)',
      '  config/b.ts:1  context.clientHooks.register(a, b)',
    ])
  })

  it('cópia local do plugin de CSRF: o registro dele, que o servidor ignora sem aviso, não é pendência; outro é', () => {
    const plugin = (rest: string) =>
      `export const p = {\n  name: 'csrf-protection',\n  setup(context) {\n    const clientHooks = (context as any).clientHooks\n    clientHooks.register('onEdenInit', codigo())\n${rest}  },\n}\n`
    expect(textCodePending(project({ 'plugins/csrf-protection/index.ts': plugin('') }))).toEqual([])
    expect(
      listed({ 'plugins/csrf/index.ts': plugin("    clientHooks.register('onLiveConnect', codigo())\n") }),
    ).toEqual(["  plugins/csrf/index.ts:6  clientHooks.register('onLiveConnect', codigo())"])
  })

  it('linha comprida sai cortada; projeto sem plugin que registre texto não tem pendência', () => {
    const long = `context.clientHooks.register('onEdenInit', '${'x'.repeat(200)}')`
    const [, , line = ''] = textCodePending(project({ 'plugins/grande/index.ts': long }))
    expect(line).toMatch(/^ {2}plugins\/grande\/index\.ts:1 {2}context\.clientHooks\.register\('onEdenInit', 'x+…$/)
    expect(line.length).toBeLessThan(140)
    const clean = project({
      'plugins/limpo/index.ts': "export default { name: 'limpo', setup: ({ logger }) => logger.info('oi') }\n",
      'app/server/index.ts': 'framework.use(limpo)\n',
    })
    expect(textCodePending(clean)).toEqual([])
    expect(textCodePending(project({ 'package.json': '{}' }))).toEqual([])
  })
})
