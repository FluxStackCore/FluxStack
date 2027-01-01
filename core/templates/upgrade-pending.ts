/**
 * O que o `upgrade` não consegue fazer pelo dono e nenhuma conferência acusa: tipos, testes e build passam, e o site
 * muda de comportamento. Cada pendência sai no fim, com o arquivo e a linha a escrever.
 */
import { existsSync, readdirSync, readFileSync } from 'fs'
import { join, posix } from 'path'

const sourceFiles = (root: string, dir: string, pattern: RegExp): string[] =>
  existsSync(join(root, dir))
    ? readdirSync(join(root, dir), { recursive: true, encoding: 'utf-8' })
        .map((file) => `${dir}/${file.replaceAll('\\', '/')}`)
        .filter((file) => pattern.test(file) && !file.includes('/node_modules/'))
    : []

/** O trecho entre a chave que abre em `open` e a que fecha. Texto e comentário com chave solta enganam: `undefined`. */
function braces(text: string, open: number): string | undefined {
  let depth = 0
  for (let i = open; i < text.length; i++) {
    if (text[i] === '{') depth++
    else if (text[i] === '}' && --depth === 0) return text.slice(open + 1, i)
  }
  return undefined
}

/** As chaves do primeiro nível de um objeto escrito por extenso. */
function topLevelKeys(body: string): string[] {
  const keys: string[] = []
  let depth = 0
  for (const line of body.split('\n')) {
    const key = depth === 0 ? /^\s*(?:'([^']+)'|"([^"]+)"|([A-Za-z_$][\w$]*))\s*[:,]/.exec(line) : null
    if (key) keys.push(key[1] ?? key[2] ?? key[3] ?? '')
    for (const char of line) {
      if ('{[('.includes(char)) depth++
      else if ('}])'.includes(char)) depth--
    }
  }
  return keys
}

export interface UndeclaredComponent {
  name: string
  file: string
  line: number
  /** Campos de `defaultState`, quando ele é um objeto escrito na classe. */
  stateKeys: string[] | undefined
}

/** Classes de `app/server/live` com estado e sem `updatableFields` nem `mountFields`: o navegador não grava nelas. */
export function undeclaredLiveComponents(root: string): UndeclaredComponent[] {
  const found: UndeclaredComponent[] = []
  for (const file of sourceFiles(root, 'app/server/live', /\.tsx?$/)) {
    if (/auto-generated-|\/rooms\//.test(file)) continue
    const text = readFileSync(join(root, file), 'utf-8')
    for (const match of text.matchAll(
      /^export (?:default )?(?:abstract )?class (\w+)[^\n{]*\bextends LiveComponent\b[^\n]*\{/gm,
    )) {
      const body = braces(text, match.index + match[0].length - 1)
      if (body === undefined || !/^\s*static defaultState\b/m.test(body)) continue
      if (/^\s*static (updatableFields|mountFields)\b/m.test(body)) continue
      const state = /^\s*static defaultState\b[^=\n]*=\s*\{/m.exec(body)
      const stateBody = state ? braces(body, state.index + state[0].length - 1) : undefined
      found.push({
        name: match[1] ?? '',
        file,
        line: text.slice(0, match.index).split('\n').length,
        stateKeys: stateBody === undefined ? undefined : topLevelKeys(stateBody).filter((key) => !key.startsWith('$')),
      })
    }
  }
  return found
}

interface ScreenWrites {
  updatable: Set<string>
  mount: Set<string>
  /** Há uso que não dá para ler: campo que vem de variável, ou o componente passado adiante. */
  unsure: boolean
}

/** O que as telas de `app/client` gravam em cada componente: `$field('x')`, `$set('x')`, `x.campo = ...`, `initialState`. */
function screenWrites(root: string, components: UndeclaredComponent[]): Map<string, ScreenWrites> {
  const writes = new Map(
    components.map(({ name }) => [name, { updatable: new Set<string>(), mount: new Set<string>(), unsure: false }]),
  )
  for (const file of sourceFiles(root, 'app/client', /\.[jt]sx?$/)) {
    const text = readFileSync(join(root, file), 'utf-8')
    for (const component of components) {
      const entry = writes.get(component.name)
      if (!entry || !new RegExp(`\\b${component.name}\\b`).test(text)) continue
      const uses = [...text.matchAll(new RegExp(`Live\\.use\\(\\s*${component.name}\\b`, 'g'))]
      const named = [
        ...text.matchAll(new RegExp(`(?:const|let)\\s+(\\w+)\\s*=\\s*Live\\.use\\(\\s*${component.name}\\b`, 'g')),
      ]
      // Desestruturado, devolvido de um hook, passado como prop: os campos gravados podem estar em outro lugar
      if (uses.length !== named.length) entry.unsure = true
      for (const use of uses) {
        const initial = /^[^)]*?\binitialState\s*:\s*\{/.exec(text.slice(use.index, use.index + 400))
        const body = initial ? braces(text, use.index + initial[0].length - 1) : undefined
        if (initial && body === undefined) entry.unsure = true
        for (const key of body === undefined ? [] : topLevelKeys(body)) entry.mount.add(key)
      }
      for (const [, variable = ''] of named) {
        const call = new RegExp(`\\b${variable}\\.\\$(?:field|set)\\(\\s*(?:'([^']+)'|"([^"]+)"|(.))`, 'g')
        for (const [, single, double] of text.matchAll(call)) {
          const field = single ?? double
          if (field) entry.updatable.add(field)
          else entry.unsure = true
        }
        for (const [, field = ''] of text.matchAll(new RegExp(`\\b${variable}\\.(\\w+)\\s*=(?!=)`, 'g'))) {
          entry.updatable.add(field)
        }
        // A tela entrega o componente a outra, que pode gravar
        if (new RegExp(`[={(,]\\s*${variable}\\s*[}),]`).test(text)) entry.unsure = true
      }
    }
  }
  return writes
}

const list = (name: string, fields: string[]) =>
  `static ${name} = [${fields.map((field) => `'${field}'`).join(', ')}] as const`

/** Linhas para o fim do `upgrade`, ou nenhuma. */
export function liveFieldsPending(root: string): string[] {
  const components = undeclaredLiveComponents(root)
  if (components.length === 0) return []
  const writes = screenWrites(root, components)
  const lines = [
    'Live Components sem `static updatableFields`: o navegador não grava mais campo nenhum deles ($field, $set e',
    'initialState param de funcionar, sem erro na tela). Escreva em cada classe:',
  ]
  for (const { name, file, line, stateKeys } of components) {
    const found = writes.get(name)
    const known = (fields: Set<string>) => [...fields].filter((field) => !stateKeys || stateKeys.includes(field))
    const updatable = found ? known(found.updatable) : []
    const mount = found ? known(found.mount).filter((field) => !updatable.includes(field)) : []
    // Sem o `defaultState` por extenso não há como conferir os nomes
    const sure = found && !found.unsure && stateKeys !== undefined
    lines.push(`  ${file}:${line}  ${name}`)
    if (!sure) {
      const seen = updatable.length > 0 ? `; já achei ${updatable.join(', ')}` : ''
      lines.push(
        `    ${list('updatableFields', updatable.length > 0 ? updatable : ['campo'])}   (confira nas telas${seen})`,
      )
    } else if (updatable.length === 0 && mount.length === 0) {
      lines.push(`    ${list('updatableFields', [])}   (nenhuma tela grava nele)`)
    } else {
      lines.push(`    ${list('updatableFields', updatable)}`)
    }
    if (mount.length > 0) lines.push(`    ${list('mountFields', mount)}   (só no initialState)`)
  }
  lines.push("  Para deixar como era antes, com todos os campos abertos: static updatableFields = '*'")
  return lines
}

/** Os arquivos de `config/system` que até a 1.26 declaravam os campos do framework. O dos textos do Swagger é do projeto. */
export const SYSTEM_CONFIG = /^config\/system\/(?!swagger\.)[^/]+\.config\.ts$/

/**
 * O dono tinha mudado um padrão em `config/system` e, no conflito, ficou com o arquivo dele: tipos e testes passam, mas
 * o framework lê os campos de `core/config/system`, e o valor mudado só chega a quem importa aquele arquivo.
 */
export function systemConfigPending(root: string): string[] {
  const kept = sourceFiles(root, 'config/system', /\.config\.ts$/).filter(
    (file) =>
      SYSTEM_CONFIG.test(file) &&
      existsSync(join(root, 'core', file)) &&
      !readFileSync(join(root, file), 'utf-8').includes('core/config/system/'),
  )
  if (kept.length === 0) return []
  return [
    'Arquivos de config/system que ainda declaram os campos. O framework não lê mais deles: lê os de core/config/system,',
    'e o valor que você mudou só vale para o código que importa o arquivo antigo. Deixe em cada um só as duas linhas:',
    ...kept.flatMap((file) => {
      const target = `'../../core/${file.replace(/\.ts$/, '')}'`
      return [
        `  ${file} ainda declara os campos`,
        `    export * from ${target}`,
        `    export { default } from ${target}`,
      ]
    }),
    '  E leve o que você tinha mudado: valor padrão vai para o .env; campo seu vai para um config/<nome>.config.ts seu.',
  ]
}

/** As partes que o framework lia de `@config` até a 1.26; as outras, só o código de `app/` lê de lá. */
const READ_BY_FRAMEWORK = ['app', 'build', 'client', 'csrf', 'logger', 'plugins', 'security', 'server', 'session']
  .map((part) => ({ name: `${part}Config`, file: `core/config/system/${part}.config.ts` }))
  .concat({ name: 'fluxStackConfig', file: 'core/config/system/fluxstack.config.ts' })

/** O arquivo do dono em que `name`, exportado por `file`, é declarado; `undefined` se vem do framework ou não achei. */
function declaredBy(root: string, file: string, name: string, seen = new Set<string>()): string | undefined {
  const key = `${file}:${name}`
  const ofFramework = file.startsWith('core/') || (SYSTEM_CONFIG.test(file) && existsSync(join(root, 'core', file)))
  if (ofFramework || seen.has(key) || !existsSync(join(root, file))) return undefined
  seen.add(key)
  const text = readFileSync(join(root, file), 'utf-8').replace(/\/\*[\s\S]*?\*\/|(?<=^|\s)\/\/.*$/gm, '')

  const follow = (source: string, wanted: string): string | undefined => {
    const path = source.startsWith('.')
      ? posix.join(posix.dirname(file), source)
      : source.replace(/^@(config|core)(?=\/|$)/, '$1').replace(/^@(server|client|shared)\//, 'app/$1/')
    const base = path.replace(/\.[jt]s$/, '')
    const target = [`${base}.ts`, `${base}/index.ts`].find((candidate) => existsSync(join(root, candidate)))
    return target && declaredBy(root, target, wanted, seen)
  }
  /** `{ a, b as c }` de cada `import` ou `export`, com o arquivo de que vem. */
  const clauses = (keyword: string) =>
    [
      ...text.matchAll(
        new RegExp(`^\\s*${keyword}\\s+(?:\\w+\\s*,\\s*)?\\{([^}]*)\\}(?:\\s*from\\s*['"]([^'"]+)['"])?`, 'gm'),
      ),
    ].flatMap(([, items = '', source]) =>
      items.split(',').map((item) => {
        const [original = '', renamed = original] = item.trim().split(/\s+as\s+/)
        return { original, renamed, source }
      }),
    )
  const ofLocal = (local: string): string | undefined => {
    if (new RegExp(`^\\s*(?:export\\s+)?(?:const|let|var)\\s+${local}\\b`, 'm').test(text)) return file
    const imported = clauses('import').find(({ renamed }) => renamed === local)
    if (imported?.source) return follow(imported.source, imported.original)
    const [, source] = new RegExp(`^\\s*import\\s+${local}\\b[^'"]*from\\s*['"]([^'"]+)['"]`, 'm').exec(text) ?? []
    return source && follow(source, 'default')
  }

  const exported = clauses('export').find(({ renamed }) => renamed === name)
  if (exported) return exported.source ? follow(exported.source, exported.original) : ofLocal(exported.original)
  if (name === 'default') {
    const [, local] = /^\s*export\s+default\s+(\w+)\s*;?\s*$/m.exec(text) ?? []
    return local ? ofLocal(local) : /^\s*export\s+default\b/m.test(text) ? file : undefined
  }
  if (new RegExp(`^\\s*export\\s+(?:const|let|var)\\s+${name}\\b`, 'm').test(text)) return file
  for (const [, source = ''] of text.matchAll(/^\s*export\s*\*\s*from\s*['"]([^'"]+)['"]/gm)) {
    const found = follow(source, name)
    if (found) return found
  }
  return undefined
}

/**
 * O dono trocava uma parte da configuração do framework em `config/index.ts`. Até a 1.26 o framework lia de `@config` e
 * a troca valia para ele; agora só vale para quem importa `@config`, e nada falha.
 */
export function replacedConfigPending(root: string): string[] {
  const replaced = READ_BY_FRAMEWORK.flatMap(({ name, file }) => {
    const mine = existsSync(join(root, file)) && declaredBy(root, 'config/index.ts', name)
    return mine ? [`  ${name}, que vem de ${mine} (as variáveis estão em ${file})`] : []
  })
  if (replaced.length === 0) return []
  return [
    'Partes da configuração do framework que o seu config/index.ts troca por outra. O framework não lê mais de @config:',
    'lê de core/config/system, e o que você mudou só vale para o código que importa @config. Ponha o valor no .env:',
    ...replaced,
  ]
}

/** Os que vêm no modelo; só o primeiro existe em todo projeto. */
const MODEL_PROVIDERS = ['InMemoryUserProvider', 'SqliteUserProvider', 'PostgresUserProvider']

/**
 * O dono tinha mudado `app/server/auth/index.ts` (contas ou sessões num banco) e, no conflito, ficou com o arquivo
 * novo: nada falha, e as contas voltam para a memória.
 */
export function accountsPending(root: string): string[] {
  const entry = join(root, 'app/server/index.ts')
  if (!existsSync(entry) || !/\binitAuth\(\s*\)/.test(readFileSync(entry, 'utf-8'))) return []
  const providers = sourceFiles(root, 'app/server', /\.ts$/)
    .filter((file) => !file.endsWith('.example.ts'))
    .flatMap((file) => [
      ...readFileSync(join(root, file), 'utf-8').matchAll(
        /^(?:export )?class (\w+)[^{\n]*\bimplements UserProvider\b/gm,
      ),
    ])
    .map(([, name = '']) => name)
    .filter((name) => !MODEL_PROVIDERS.includes(name))
  const provider = providers[0] ? `new ${providers[0]}()` : 'new SeuProvider()'
  return [
    'Você tinha mudado app/server/auth/index.ts, e agora contas e sessões estão na memória: somem ao reiniciar, e quem',
    'já tinha conta não consegue entrar. O que era feito naquele arquivo passa a ser dito em app/server/index.ts:',
    `    initAuth({ provider: ${provider}, sessionStore: /* onde ficam as sessões, se não for a memória */ })`,
    '  Guia: https://github.com/FluxStackCore/FluxStack/blob/main/LLMD/resources/database.md',
  ]
}
