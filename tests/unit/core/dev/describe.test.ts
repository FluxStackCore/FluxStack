// O que a tela de erro e o terminal do dev dizem de cada erro comum.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { config, defineConfig, type ConfigSchema } from '@fluxstack/config'
import { describeDevError, type DescribeOptions } from '@core/dev/describe'
import { devErrorText } from '@core/dev/print'
import { isProjectFile, relativePath } from '@core/dev/stack'
import { hydrationMismatch } from '@core/dev/tools'

const root = mkdtempSync(join(tmpdir(), 'erros-'))
const PAGE = 'app/client/src/pages/post.tsx'
const FIELDS = 'core/config/system/auth.config.ts'
const FILES = {
  [PAGE]: `import { Cartao } from '../components/Cartao'\nimport _ from 'lodash'\n\nexport default async function Post() {\n  const post = buscar(1)\n  return <h1>{post.titulo.toUpperCase()}</h1>\n}\n`,
  'app/client/src/live/Busca.tsx': `'use client'\nimport { listar } from '@server/artigos'\n`,
  'app/server/rota.ts': `// carrinho: './nada'\nimport type { frete } from '@config'\nimport { lojaConfig } from '@config/system/loja.config'\nimport {\n  appConfig,\n  frete as valor,\n} from '@config'\nimport { x } from '@config/system/naoexiste.config'\n`,
  'app/server/outra.ts': `import { frete } from './frete'\n`,
  'app/server/repassa.ts': `import { tarifa as minha } from '@config'\nexport { tarifa } from '@config'\n`,
  'config/index.ts': 'export const appConfig = {}\n',
  '.env': 'SENHA=123\n',
  [FIELDS]: `import { defineConfig, integerBetween } from '../define'\nexport const authConfig = defineConfig({\n  rounds: integerBetween('AUTH_BCRYPT_ROUNDS', 10, 4, 31),\n})\n`,
}
beforeAll(() => {
  for (const [file, code] of Object.entries(FILES)) {
    mkdirSync(dirname(join(root, file)), { recursive: true })
    writeFileSync(join(root, file), code)
  }
})
afterEach(() => void vi.unstubAllGlobals())
afterAll(() => rmSync(root, { recursive: true, force: true }))

const thrown = (message: string, ...stack: string[]) =>
  Object.assign(new Error(message), { stack: [`Error: ${message}`, ...stack].join('\n') })
const at = (file: string, line: number, column = 1, fn = 'fn') => `    at ${fn} (${join(root, file)}:${line}:${column})`
const about = (error: unknown, options: Partial<DescribeOptions> = {}) =>
  describeDevError(error, { title: 'Página /post', root, ...options })

describe('import que não existe', () => {
  it.each([
    [
      `Failed to load url ./x (resolved id: ./x) in ${root}/${PAGE}. Does the file exist?`,
      "O arquivo './x' não existe",
    ],
    [`Cannot find module 'lodash' imported from '${root}/${PAGE}'`, "O pacote 'lodash' não está instalado"],
    [`Cannot find package 'lodash' from '${root}/${PAGE}'`, "O pacote 'lodash' não está instalado"],
    [`Failed to resolve import "./y" from "src/pages/post.tsx". Does the file exist?`, "O arquivo './y' não existe"],
  ])('%s', (message, expected) => {
    expect(about(new Error(message))).toMatchObject({ message: expected, place: { file: PAGE } })
  })

  it('pacote: a linha do import e o comando que instala', () => {
    const error = about(new Error(`Cannot find module 'lodash' imported from '${root}/${PAGE}'`))
    expect(error).toMatchObject({ hint: 'rode: bun add lodash', place: { line: 2, column: 15 } })
    expect(error.code?.map(({ line }) => line)).toEqual([1, 2, 3, 4, 5])
  })

  it('pacote com escopo e subcaminho instala pelo nome do pacote', () => {
    const error = about(new Error(`Cannot find module '@tanstack/query/core' imported from '${root}/${PAGE}'`))
    expect(error.hint).toBe('rode: bun add @tanstack/query')
  })

  /** O que o Bun responde ao seguir um import do projeto de teste. */
  const bunFinds = (files: Record<string, string>) =>
    vi.stubGlobal('Bun', {
      resolveSync(specifier: string) {
        const file = files[specifier]
        if (!file) throw new Error('não achei')
        return join(root, file)
      },
    })

  it('apelido que o Bun corta como se fosse pacote: o nome inteiro, na linha do import que não leva a nada', () => {
    bunFinds({ '@config': 'config/index.ts', '@config/system/loja.config': 'config/system/loja.config.ts' })
    const error = about(new Error(`Cannot find package '@config/system' from '${root}/app/server/rota.ts'`))
    expect(error).toMatchObject({
      message: "O arquivo '@config/system/naoexiste.config' não existe",
      place: { file: 'app/server/rota.ts', line: 8 },
    })
  })

  it('nome que o arquivo não exporta: a linha de quem o importa, e não o começo do arquivo importado', () => {
    bunFinds({ '@config': 'config/index.ts', './frete': 'app/server/frete.ts' })
    const error = about(new Error(`Export named 'frete' not found in module '${join(root, 'config/index.ts')}'.`))
    expect(error).toMatchObject({
      message: "config/index.ts não exporta 'frete'",
      place: { file: 'app/server/rota.ts', line: 6, column: 3 },
    })
    expect(error.hint).toContain('neste import')
  })

  it('nome reexportado que não existe, que o Bun diz com outra frase: a linha de quem o reexporta', () => {
    bunFinds({ '@config': 'config/index.ts' })
    expect(about(new SyntaxError("export 'tarifa' not found in '@config'"))).toMatchObject({
      message: "@config não exporta 'tarifa'",
      place: { file: 'app/server/repassa.ts', line: 2, column: 10 },
    })
    expect(about(new SyntaxError("export 'ninguem' not found in '@config'")).place).toBeUndefined()
  })

  it('sem achar quem importa, mostra o arquivo que devia exportar', () => {
    bunFinds({})
    const error = about(new Error(`Export named 'frete' not found in module '${join(root, 'config/index.ts')}'.`))
    expect(error).toMatchObject({ place: { file: 'config/index.ts', line: 1 } })
  })
})

it('erro de sintaxe: a mensagem do compilador, sem o desenho dele, e a tag que falta fechar', () => {
  const message = [
    'Transform failed with 1 error:\n',
    "\u001b[31m[PARSE_ERROR] Expected corresponding JSX closing tag for 'h1'.\u001b[0m",
    `   ╭─[ ${PAGE}:6:10 ]`,
    '   │',
    ' 6 │  ─┬',
  ].join('\n')
  expect(about(new Error(message))).toMatchObject({
    message: "Expected corresponding JSX closing tag for 'h1'.",
    place: { file: PAGE, line: 6, column: 10 },
    hint: 'feche a tag: </h1>',
  })
})

it('mensagem do framework: o lugar e o que fazer saem do texto, que é o que o Vite repassa', () => {
  const error = about(new Error(`post.tsx usa useState.\n    em ${PAGE}:3:1\nO que fazer: comece com 'use client'.`))
  expect(error).toMatchObject({
    message: 'post.tsx usa useState.',
    place: { file: PAGE, line: 3 },
    hint: "comece com 'use client'.",
  })
})

it('código do servidor numa tela: a linha do import, e não o começo do arquivo', () => {
  const text = 'Código do servidor no navegador: app/client/src/live/Busca.tsx importa app/server/artigos.ts.'
  expect(about(new Error(text)).place).toMatchObject({ file: 'app/client/src/live/Busca.tsx', line: 2 })
})

describe('erro ao rodar', () => {
  it('await esquecido: diz qual chamada', () => {
    const error = about(thrown("undefined is not an object (evaluating 'post.titulo.toUpperCase')", at(PAGE, 6, 20)))
    expect(error.hint).toContain('const post = await buscar(...)')
    expect(error.place).toEqual({ fn: 'fn', file: PAGE, line: 6, column: 20 })
  })

  it('biblioteca feita para o Next: não manda instalar o `next` nem fala do React', () => {
    const inside = `    at useContext (${join(root, 'node_modules/next/dist/client/link.js')}:1:1)`
    const missing = new Error(`Cannot find module 'next/link' imported from '${root}/${PAGE}'`)
    for (const error of [thrown('null is not an object', inside), missing]) {
      expect(about(error).hint).toContain('adaptador para React puro')
    }
  })

  // Recharts numa página sem 'use client': o erro nasce dentro da biblioteca (FluxStackCore/FluxStack#165).
  it.each([
    "createContext is not a function. (In 'createContext(null)', 'createContext' is undefined)",
    "W.createContext is not a function. (In 'W.createContext(null)', 'W.createContext' is undefined)",
    'useState is not a function',
    'Class extends value undefined is not a constructor or null',
  ])("biblioteca de tela numa página do servidor: manda pôr 'use client' (%s)", (message) => {
    const { hint } = about(thrown(message, `    at fn (${join(root, 'node_modules/recharts/es6/index.js')}:1:1)`))
    expect(hint).toContain("'use client'")
    expect(hint).toContain('biblioteca de tela')
    expect(hint).not.toContain('escrito certo')
  })

  it('a pilha traz só o projeto; framework e bibliotecas ficam à parte', () => {
    const error = about(
      thrown('x', at('node_modules/react/index.js', 1), at(PAGE, 6, 1, 'Post'), at('core/framework/server.ts', 9)),
    )
    expect(error.stack.map(({ file }) => file)).toEqual([PAGE])
    expect(error.hidden.map(({ file }) => file)).toEqual(['node_modules/react/index.js', 'core/framework/server.ts'])
  })

  // Um valor errado do .env aparece na linha do campo, que é do framework (#116).
  it.each(['core', 'node_modules/fluxstack', '../../node_modules/fluxstack'])(
    'com o framework em %s, os campos da configuração contam e o resto dele não',
    (folder) => {
      const files = [
        'config/system/server.config.ts',
        'config/define.ts',
        'framework/server.ts',
        'node_modules/x/config/system/a.js',
      ]
      const error = about(thrown('x', ...files.map((file) => at(`${folder}/${file}`, 1))))
      expect(error.stack.map(({ file }) => file)).toEqual([`${folder}/config/system/server.config.ts`])
    },
  )

  // `readFileSync` com `\0` lança, e a tela de erro lê cada arquivo do projeto atrás do componente (#116).
  it('módulo que o Vite inventa não é arquivo do projeto', () => {
    const proxy = '\0virtual:vite-rsc/client-in-server-package-proxy/C%3A%2Fp%2Fnode_modules%2Ffluxstack%2Faddress.tsx'
    expect(isProjectFile(relativePath(process.cwd(), proxy))).toBe(false)
    expect(isProjectFile(relativePath(process.cwd(), join(process.cwd(), PAGE)))).toBe(true)
  })

  it('sem linha do projeto na pilha, vale o componente que o React desenhava', () => {
    const error = about(thrown('x', at('node_modules/react/index.js', 1)), { componentStack: at(PAGE, 6, 10) })
    expect(error.place).toMatchObject({ file: PAGE, line: 6 })
  })

  it('causas em ordem', () => {
    const error = new Error('não salvou', { cause: new Error('banco fora', { cause: new TypeError('porta') }) })
    expect(about(error).causes).toEqual(['banco fora', 'TypeError: porta'])
  })

  it('o que foi lançado pode não ser um Error', () => {
    expect(about('texto').message).toBe('texto')
    expect(about({ status: 3 }).message).toBe('{"status":3}')
    expect(about(undefined).message).toBeTruthy()
  })

  it('nunca mostra o conteúdo de um .env', () => {
    expect(about(thrown('x', at('.env', 1))).code).toBeUndefined()
  })
})

describe('configuração inválida', () => {
  afterEach(() => vi.unstubAllEnvs())

  /** O erro do `@fluxstack/config` seguinte ao 1.1.0: leva `code`, e cada problema o seu, com a variável em `env`. */
  const coded = (errors: unknown, message = 'um texto que ninguém precisa ler') =>
    Object.assign(new Error(message), { name: 'ConfigValidationError', code: 'CONFIG_INVALID', errors })
  const MISSING = {
    field: 'chave',
    code: 'REQUIRED',
    env: 'PAGAMENTO_KEY',
    message: "Falta a variável de ambiente PAGAMENTO_KEY (campo 'chave')",
  }
  const NOT_A_NUMBER = {
    field: 'server.port',
    code: 'INVALID_TYPE',
    env: 'PORT',
    message: "PORT precisa ser um número (campo 'server.port')",
    value: 'abc',
  }

  it('pacote 1.1.0, sem código: reconhece pelo texto em inglês', () => {
    const error = about(
      new Error(
        "Configuration validation failed:\n  - Field 'chave' is required: set PAGAMENTO_KEY\n" +
          '  - Field \'port\' (from PORT): expected a number (got: "abc")\n\nPlease check your environment variables.',
      ),
    )
    expect(error.message).toBe(
      "Falta a variável de ambiente PAGAMENTO_KEY (campo 'chave')\nField 'port' (from PORT): expected a number (got: \"abc\")",
    )
    expect(error.hint).toBe('ponha no arquivo .env e ligue de novo:\nPAGAMENTO_KEY=...')
  })

  it('pacote novo: reconhece pelo código, e a variável que falta vem de `env`, não do texto', () => {
    const error = about(coded([MISSING, NOT_A_NUMBER]))
    expect(error.message).toBe(
      "Falta a variável de ambiente PAGAMENTO_KEY (campo 'chave')\n" +
        'PORT precisa ser um número (campo \'server.port\'); valor recebido: "abc"',
    )
    expect(error.hint).toBe('ponha no arquivo .env e ligue de novo:\nPAGAMENTO_KEY=...')
  })

  it('pacote novo, só valor errado: manda corrigir o valor, e não criar a variável', () => {
    const error = about(coded([NOT_A_NUMBER]))
    expect(error.message).toBe('PORT precisa ser um número (campo \'server.port\'); valor recebido: "abc"')
    expect(error.hint).toBe('corrija o valor no arquivo .env e ligue de novo.')
  })

  it('dois campos com a mesma variável: os dois problemas aparecem, e a linha do .env sai uma vez', () => {
    const hint = 'ponha no arquivo .env e ligue de novo:\nPAGAMENTO_KEY=...\nPAGAMENTO_URL=...'
    const other = { ...MISSING, field: 'estorno.chave', message: 'Falta PAGAMENTO_KEY (estorno)' }
    const url = { ...MISSING, field: 'url', env: 'PAGAMENTO_URL', message: 'Falta PAGAMENTO_URL' }
    const error = about(coded([MISSING, other, url]))
    expect(error.message.split('\n')).toHaveLength(3)
    expect(error.hint).toBe(hint)

    const old = about(
      new Error(
        "Configuration validation failed:\n  - Field 'chave' is required: set PAGAMENTO_KEY\n" +
          "  - Field 'estorno.chave' is required: set PAGAMENTO_KEY\n  - Field 'url' is required: set PAGAMENTO_URL\n",
      ),
    )
    expect(old.message.split('\n')).toHaveLength(3)
    expect(old.hint).toBe(hint)
  })

  it('o texto do problema pode trazer controles do terminal: saem', () => {
    const error = about(coded([{ ...NOT_A_NUMBER, message: 'PORT\u001b[2J precisa ser um número' }]))
    expect(error.message).toBe('PORT precisa ser um número; valor recebido: "abc"')
  })

  it.each([
    ['lista vazia', []],
    ['sem lista', undefined],
    ['lista de outra coisa', ['texto', null, { code: 'REQUIRED' }]],
  ])('código sem os problemas (%s): mostra o texto do erro, sem quebrar', (_, errors) => {
    const error = about(coded(errors, 'Configuração inválida\n\nO que fazer: confira o arquivo .env.'))
    expect(error.message).toBe('Configuração inválida')
    expect(error.hint).toBe('confira o arquivo .env.')
  })

  it('o `code` de outro erro (ENOENT) não é confundido', () => {
    const error = about(Object.assign(new Error('arquivo sumiu'), { code: 'ENOENT', errors: [MISSING] }))
    expect(error.message).toBe('arquivo sumiu')
  })

  // Com o pacote que estiver em node_modules: o 1.1.0 do lockfile ou um mais novo.
  it('com o pacote instalado: o nome da variável e o que escrever no .env', () => {
    vi.stubEnv('FLUXSTACK_TESTE_PORTA', 'abc')
    const failed = (schema: ConfigSchema) => {
      try {
        defineConfig(schema)
      } catch (error) {
        return about(error)
      }
      throw new Error('a configuração deveria ter sido recusada')
    }

    const missing = failed({ chave: config.string('FLUXSTACK_TESTE_FALTA', undefined, true) })
    expect(missing.message).toBe("Falta a variável de ambiente FLUXSTACK_TESTE_FALTA (campo 'chave')")
    expect(missing.hint).toBe('ponha no arquivo .env e ligue de novo:\nFLUXSTACK_TESTE_FALTA=...')

    const invalid = failed({ porta: config.number('FLUXSTACK_TESTE_PORTA', 3000) })
    expect(invalid.message).toContain('FLUXSTACK_TESTE_PORTA')
    expect(invalid.message).toContain('"abc"')
    expect(invalid.hint).toBe('corrija o valor no arquivo .env e ligue de novo.')
  })
})

it('valor errado no .env: o lugar é o campo, que mora no framework (#116)', () => {
  const error = about(
    thrown(
      'Configuration validation failed:\n  - AUTH_BCRYPT_ROUNDS precisa ser um número inteiro, de 4 a 31 (got: 99)\n\nx',
      at('node_modules/@fluxstack/config/dist/index.js', 371, 36, 'defineConfig'),
      at(FIELDS, 2, 27, 'module code'),
      at('core/framework/server.ts', 5),
    ),
  )
  expect(error.message).toBe('AUTH_BCRYPT_ROUNDS precisa ser um número inteiro, de 4 a 31 (got: 99)')
  expect(error.place).toMatchObject({ file: FIELDS, line: 2, column: 27 })
  expect(error.code?.find(({ line }) => line === 3)?.text).toContain('AUTH_BCRYPT_ROUNDS')
  expect(error.hidden.map(({ file }) => file)).toEqual([
    'node_modules/@fluxstack/config/dist/index.js',
    'core/framework/server.ts',
  ])
})

it('no terminal: caminho clicável, linha marcada e controles do terminal neutralizados', () => {
  const text = devErrorText(about(thrown('x\u001b[2Jy', at(PAGE, 6, 10))))
  expect(text).toContain(`${PAGE}:6:10`)
  expect(text).toMatch(/> 6 \| {3}return <h1>/)
  expect(text).not.toContain('\u001b[2J')
})

it('hidratação: separa os dois lados da árvore do React, sem confundir com a lista de motivos', () => {
  const message = [
    "Hydration failed because the server rendered text didn't match the client.",
    '',
    '- Variable input such as `Date.now()`',
    '',
    'https://react.dev/link/hydration-mismatch',
    '',
    '  <Pagina>',
    '    <Relogio>',
    '      <p>',
    '+       10:01',
    '-       10:00',
  ].join('\n')
  expect(hydrationMismatch(message)).toEqual({ component: 'Relogio', diff: { server: '10:00', browser: '10:01' } })
  expect(hydrationMismatch('outro erro')).toBeNull()
})
