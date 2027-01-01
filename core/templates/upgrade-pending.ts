/**
 * O que o `upgrade` não consegue fazer pelo dono e nenhuma conferência acusa: tipos, testes e build passam, e o site
 * muda de comportamento. Cada pendência sai no fim, com o arquivo e a linha a escrever.
 */
import { existsSync, readdirSync, readFileSync } from 'fs'
import { join, posix } from 'path'
import { isJsonObject } from '../utils/json'
import { compareVersions, isVersion } from '../utils/version-compare'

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

/** As partes da configuração que são do framework. Em `config/system` há também os textos do Swagger, que são do projeto. */
export const SYSTEM_PARTS =
  'app auth build cache client csrf database fluxstack jobs logger monitoring plugins security server session'.split(
    ' ',
  )

/** Os arquivos de `config/system` que até a 1.26 declaravam os campos do framework, e agora só apontam para ele. */
export const SYSTEM_CONFIG = new RegExp(`^config/system/(${SYSTEM_PARTS.join('|')})\\.config\\.ts$`)

/**
 * O dono tinha mudado um padrão em `config/system` e, no conflito, ficou com o arquivo dele: tipos e testes passam, mas
 * o framework lê os campos do pacote, e o valor mudado só chega a quem importa aquele arquivo.
 */
export function systemConfigPending(root: string): string[] {
  const kept = sourceFiles(root, 'config/system', /\.config\.ts$/).filter(
    (file) =>
      SYSTEM_CONFIG.test(file) &&
      !['fluxstack', '@core'].some((from) => readFileSync(join(root, file), 'utf-8').includes(`${from}/${stem(file)}`)),
  )
  if (kept.length === 0) return []
  return [
    'Arquivos de config/system que ainda declaram os campos. O framework não lê mais deles: lê os do pacote fluxstack,',
    'e o valor que você mudou só vale para o código que importa o arquivo antigo. Deixe em cada um só as duas linhas:',
    ...kept.flatMap((file) => [
      `  ${file} ainda declara os campos`,
      `    export * from 'fluxstack/${stem(file)}'`,
      `    export { default } from 'fluxstack/${stem(file)}'`,
    ]),
    '  E leve o que você tinha mudado: valor padrão vai para o .env; campo seu vai para um config/<nome>.config.ts seu.',
  ]
}

const stem = (file: string) => file.replace(/\.ts$/, '')

/** As partes que o framework lia de `@config` até a 1.26; as outras, só o código de `app/` lê de lá. */
const READ_BY_FRAMEWORK = ['app', 'build', 'client', 'csrf', 'logger', 'plugins', 'security', 'server', 'session']
  .map((part) => ({ name: `${part}Config`, file: `config/system/${part}.config.ts` }))
  .concat({ name: 'fluxStackConfig', file: 'config/system/fluxstack.config.ts' })

/** O arquivo do dono em que `name`, exportado por `file`, é declarado; `undefined` se vem do framework ou não achei. */
function declaredBy(root: string, file: string, name: string, seen = new Set<string>()): string | undefined {
  const key = `${file}:${name}`
  if (SYSTEM_CONFIG.test(file) || seen.has(key) || !existsSync(join(root, file))) return undefined
  seen.add(key)
  const text = readFileSync(join(root, file), 'utf-8').replace(/\/\*[\s\S]*?\*\/|(?<=^|\s)\/\/.*$/gm, '')

  const follow = (source: string, wanted: string): string | undefined => {
    const path = source.startsWith('.')
      ? posix.join(posix.dirname(file), source)
      : source.replace(/^@config(?=\/|$)/, 'config').replace(/^@(server|client|shared)\//, 'app/$1/')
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
    const mine = declaredBy(root, 'config/index.ts', name)
    return mine ? [`  ${name}, que vem de ${mine} (as variáveis estão em node_modules/fluxstack/${file})`] : []
  })
  if (replaced.length === 0) return []
  return [
    'Partes da configuração do framework que o seu config/index.ts troca por outra. O framework não lê mais de @config:',
    'lê do pacote fluxstack, e o que você mudou só vale para o código que importa @config. Ponha o valor no .env:',
    ...replaced,
  ]
}

/** As pastas do framework que o projeto tinha em `core/`. */
const CORE_PATH =
  /(?<![\w@/.-])(?:\.\/)?core\/((?:build|cli|client|config|dev|framework|plugins|server|testing|types|utils)\b[\w./-]*)/g

/**
 * O comando sem o que saiu na 1.27.0: o gerador pelo nome antigo, e os arquivos de `core/` pelo caminho. Uma pasta
 * `core/` que o dono tenha criado depois é dele.
 */
function withoutOldCommands(root: string, command: string): string {
  const gone = (rest: string) => !existsSync(join(root, 'core', rest))
  return command
    .replace(/\bmake:component\b/g, 'make:live')
    .replace(/\bbun (?:run )?(?:\.\/)?core\/(cli\/index\.ts)\b/g, (all, rest: string) => (gone(rest) ? 'flux' : all))
    .replace(CORE_PATH, (all, rest: string) => (gone(rest) ? `node_modules/fluxstack/${rest}` : all))
}

/** Scripts do `package.json` que chamam o que saiu na 1.27.0: só o dono sabe que os usa. */
export function scriptsPending(root: string): string[] {
  const file = join(root, 'package.json')
  const text = existsSync(file) ? readFileSync(file, 'utf-8') : '{}'
  let scripts: unknown
  try {
    scripts = (JSON.parse(text) as { scripts?: unknown } | null)?.scripts
  } catch {
    return []
  }
  const lines = text.split('\n')
  const start = lines.findIndex((line) => /^\s*"scripts"\s*:/.test(line))
  const found: string[] = []
  for (const [name, command] of Object.entries(scripts && typeof scripts === 'object' ? scripts : {})) {
    if (typeof command !== 'string') continue
    const fixed = withoutOldCommands(root, command)
    if (fixed === command) continue
    const key = `${JSON.stringify(name)}:`
    const at = lines.findIndex((line, i) => i > start && line.trimStart().startsWith(key))
    // Arquivo numa linha só: fica a linha dos scripts
    const line = (at < 0 ? Math.max(start, 0) : at) + 1
    found.push(`  package.json:${line}  ${key} ${JSON.stringify(command)}`, `    ${key} ${JSON.stringify(fixed)}`)
  }
  if (found.length === 0) return []
  return [
    'Scripts seus que chamam o que saiu: make:component, ou um arquivo de core/ pelo caminho. Troque por:',
    ...found,
  ]
}

const CODE_FILE = /\.[cm]?[jt]sx?$/
const OTHER_FILE = /(^|\/)(Dockerfile[^/]*|[^/]+\.(ya?ml|sh|jsonc?|toml))$/
const COMMENT_LINE = /^\s*(\/\/|\*|\/\*|#)/

/**
 * Linhas que citam um arquivo de `core/` pelo caminho, e não por `@core/...`. O `tsc` só acusa os imports do que ele
 * confere: a imagem, o CI e os testes ficam de fora.
 * @param files os que o Git do projeto conhece
 */
export function corePathsPending(root: string, files: string[]): string[] {
  const found: string[] = []
  const gone = (path: string) => !existsSync(join(root, path))
  for (const file of files) {
    const code = CODE_FILE.test(file)
    // O Vite carrega o vite.config.ts e o que ele importa sem ler os apelidos do tsconfig.json
    const outsideApp = !file.includes('/') || file.startsWith('config/')
    if (file.startsWith('core/') || /(^|\/)package\.json$/.test(file) || !(code || OTHER_FILE.test(file))) continue
    const text = readFileSync(join(root, file), 'utf-8')
    if (!text.includes('core/') && !/\bcore\b.*\bcore\b/.test(text)) continue
    for (const [i, line] of text.split(/\r?\n/).entries()) {
      if (COMMENT_LINE.test(line)) continue
      // '../core/x', a partir do arquivo; ou 'core/x', a partir da raiz
      const relative = [...line.matchAll(/['"`]((?:\.{1,2}\/)+core\/([^'"`]+))['"`]/g)].find(([, path = '']) => {
        const target = posix.join(posix.dirname(file), path)
        return target.startsWith('core/') && ['', '.ts', '.tsx', '/index.ts'].every((end) => gone(target + end))
      })
      const fixed = relative
        ? line.replace(relative[1] ?? '', `${outsideApp ? 'fluxstack' : '@core'}/${relative[2]}`)
        : line.replace(CORE_PATH, (all, rest: string) =>
            // './core/x', num arquivo de código, é a pasta ao lado dele
            gone(`core/${rest}`) && !(code && all.startsWith('./')) ? `node_modules/fluxstack/${rest}` : all,
          )
      const copied = /^\s*(COPY|ADD)\b.*\s(\.\/)?core\/?\s/.test(line) && gone('core/utils')
      if (fixed === line && !copied) continue
      found.push(
        `  ${file}:${i + 1}  ${line.trim()}`,
        `    ${copied ? '(apague: a pasta não existe mais)' : fixed.trim()}`,
      )
    }
  }
  if (found.length === 0) return []
  const shown = found.slice(0, 40)
  return [
    'Linhas que citam um arquivo de core/ pelo caminho. A pasta saiu do projeto; troque por:',
    ...shown,
    ...(found.length > shown.length ? [`  ... e mais ${(found.length - shown.length) / 2}`] : []),
  ]
}

/** @param files os arquivos que o projeto ainda guarda em `core/`: criados pelo dono, ou mantidos num conflito */
export function corePending(files: string[]): string[] {
  if (files.length === 0) return []
  return [
    'A pasta core/ não faz mais parte do projeto: o framework vem do pacote fluxstack, e @core/... aponta para ele.',
    'Estes arquivos ficaram nela e o framework não os lê:',
    ...files.slice(0, 20).map((file) => `  ${file}`),
    ...(files.length > 20 ? [`  ... e mais ${files.length - 20}`] : []),
    '  O que você criou: leve para app/ ou plugins/ (git mv) e acerte quem o importa por @core/...',
    `  O que era do framework: apague (git rm). ${CHANGE_FRAMEWORK}`,
  ]
}

/** O que fazer com uma mudança que o dono tinha feito no framework. */
export const CHANGE_FRAMEWORK =
  'A mudança que ainda valer vai para um plugin, uma opção do .env ou, em último caso, bun patch fluxstack (a refazer a cada versão).'

export interface FrameworkPatch {
  /** A versão em que o dono fez a mudança: o Bun só a aplica nela. */
  version: string
  file: string
  /** A versão que o projeto pede ainda é a dela. */
  applies: boolean
  /** A versão que o projeto pede. */
  wanted: string
}

/** A mudança no framework guardada com `bun patch fluxstack`. */
export function frameworkPatch(root: string): FrameworkPatch | undefined {
  const file = join(root, 'package.json')
  const pkg: unknown = existsSync(file) ? JSON.parse(readFileSync(file, 'utf-8')) : undefined
  if (!isJsonObject(pkg) || !isJsonObject(pkg.dependencies) || !isJsonObject(pkg.patchedDependencies)) return undefined
  const wanted = String(pkg.dependencies.fluxstack).replace(/^[\^~]/, '')
  if (!isVersion(wanted)) return undefined
  const line = (version: string) => version.split('.').slice(0, 2).join('.')
  const patches = Object.entries(pkg.patchedDependencies)
    .map(([name, file]) => ({ version: /^fluxstack@(.+)$/.exec(name)?.[1] ?? '', file: String(file) }))
    .filter(({ version }) => isVersion(version))
    .map((patch) => ({
      ...patch,
      wanted,
      applies: line(patch.version) === line(wanted) && compareVersions(patch.version, wanted) >= 0,
    }))
  return patches.find(({ applies }) => applies) ?? patches.at(-1)
}

/**
 * @param prefix a pasta do projeto no repositório, quando não é a raiz: sem ela, o `git apply` não aplica nada e sai com 0
 * @param update o pacote ainda é o antigo: com a linha no package.json, o Bun não o troca
 */
export const patchSteps = ({ version, file }: FrameworkPatch, prefix = '', update = false): string[] => [
  `  apague a linha "fluxstack@${version}" de patchedDependencies, no package.json`,
  ...(update ? ['  bun update fluxstack'] : []),
  '  bun patch fluxstack',
  `  git apply --directory=${posix.join(prefix, 'node_modules/fluxstack')} ${file}`,
  '      (se ele recusar, o trecho mudou no framework: refaça a mudança à mão em node_modules/fluxstack)',
  '  bun patch --commit node_modules/fluxstack',
  `  git rm ${file}`,
]

/** A mudança que não vale mais na versão pedida: o Bun deixa de aplicá-la sem avisar, e nada falha. */
export function patchPending(root: string, prefix?: string): string[] {
  const patch = frameworkPatch(root)
  if (!patch || patch.applies) return []
  return [
    `A sua mudança no framework, em ${patch.file}, fica de fora na ${patch.wanted}: o Bun só a aplica na ${patch.version}, e não avisa.`,
    'Se ela ainda vale, refaça-a neste branch, confira o site e faça o commit:',
    ...patchSteps(patch, prefix),
  ]
}

/** Os arquivos em que o servidor liga plugins e rotas. */
export const USE_FILES = ['app/server/index.ts', 'app/server/routes/index.ts']

/** O que um arquivo liga com `.use(x)`, pelo nome. Linha comentada não conta. */
export const usedIn = (text: string) =>
  [...text.replace(/^\s*(\/\/|\*).*$/gm, '').matchAll(/\.use\(\s*(?!new\b)([\w$]+)/g)].map(([, name = '']) => name)

/** @param used `arquivo:nome` de cada `.use(...)` que era do dono: sem ele, o plugin ou a rota sai do site calado */
export function usesPending(root: string, used: string[]): string[] {
  const lost = used.filter((entry) => {
    const [file = '', name = ''] = entry.split(':')
    return existsSync(join(root, file)) && !usedIn(readFileSync(join(root, file), 'utf-8')).includes(name)
  })
  if (lost.length === 0) return []
  return [
    'Plugins e rotas seus que estavam ligados e não estão mais: saíram ao resolver o conflito, e o site fica sem eles.',
    ...lost.map((entry) => `  ${entry.replace(':', ': .use(')})`),
  ]
}

/** Comentário, texto, expressão regular ou o que abre e fecha um trecho de código dentro de um texto com crase. */
const TOKEN =
  /\/\/.*|\/\*[\s\S]*?(?:\*\/|$)|'(?:\\[\s\S]|[^'\\\n])*'?|"(?:\\[\s\S]|[^"\\\n])*"?|\/(?:\\.|\[(?:\\.|[^\]\\\n])*\]|[^/\\\n[])+\/|[`{}]/g
const TEMPLATE_TEXT = /(?:\\[\s\S]|\$(?!\{)|[^`\\$])*(?:`|\$\{|$)/y
/** O que vem antes de uma expressão regular. Depois de um nome, de `)` ou de `}`, a barra é divisão ou tag. */
const BEFORE_REGEX =
  /(?:^|[(,=:[!&|?{;+\-*%~^]|=>|\b(?:return|typeof|case|in|of|void|delete|do|else|throw|await|yield))$/

/**
 * O código com espaços no lugar de comentários e textos, sem mudar posições nem linhas. Fica o nome entre colchetes de
 * `contexto['campo']`.
 */
function codeOnly(text: string): string {
  const out = text.split('')
  const blank = (from: number, to: number) => {
    for (let i = from; i < to; i++) if (out[i] !== '\n' && out[i] !== '\r') out[i] = ' '
  }
  const before = (index: number) => {
    let end = index
    while (end > 0 && /\s/.test(out[end - 1] ?? '')) end--
    return out.slice(Math.max(0, end - 12), end).join('')
  }
  const open: string[] = []
  let at = 0
  const template = () => {
    TEMPLATE_TEXT.lastIndex = at
    const found = TEMPLATE_TEXT.exec(text)?.[0] ?? ''
    blank(at, at + found.length)
    at += found.length
    if (found.endsWith('${')) open.push('${')
  }
  while (at < text.length) {
    TOKEN.lastIndex = at
    const match = TOKEN.exec(text)
    if (!match) break
    const [token] = match
    at = match.index + token.length
    if (token === '{') open.push(token)
    else if (token === '`') template()
    else if (token === '}') {
      if (open.pop() === '${') template()
    } else if (/^\/(?![/*])/.test(token) && !BEFORE_REGEX.test(before(match.index))) at = match.index + 1
    else if (!/^(['"])\w+\1$/.test(token) || !before(match.index).endsWith('[')) blank(match.index, at)
  }
  return out.join('')
}

const TEXT_CODE = /\bclientHooks(?:['"]\s*\])?\s*[!?]?\.\s*register\b/g
/**
 * Sem a chamada direta, quem pega `clientHooks` do contexto para usar de outro jeito: `const hooks = context.clientHooks`,
 * `{ clientHooks: hooks }`, `{ clientHooks: { register } }`. Só o tipo não conta: `clientHooks: PluginClientHooksAPI`,
 * `PluginContext['clientHooks']`.
 */
const TEXT_CODE_ALIAS = new RegExp(
  [
    /\.\s*clientHooks\b/,
    /(?<=[\w$)\]]\s*|\?\.\s*)(?<!\b[A-Z]\w*[a-z]\w*)\[\s*['"]clientHooks['"]\s*\]/,
    /=\s*clientHooks\b/,
    /\bclientHooks\s*[,}]/,
    /\bclientHooks\s*:\s*(?!(?:unknown|any|object|never|undefined|null)\b)[a-z_$][\w$]*\s*[,}=]/,
    /\bclientHooks\s*:\s*\{\s*register\s*(?::\s*[a-z_$][\w$]*\s*)?[,}]/,
  ]
    .map(({ source }) => source)
    .join('|'),
  'g',
)
/** O registro do plugin de CSRF, numa cópia dele no projeto: o servidor o ignora sem aviso, e não há o que migrar. */
const CSRF_PLUGIN = /\bname\s*:\s*['"]csrf-protection['"]/
const CSRF_CALL = /^[^(]*\(\s*['"]onEdenInit['"]/

/**
 * Chamadas de `clientHooks.register` nos plugins do projeto: a função continua aceita, então tipos e build passam, e o
 * que o texto fazia na página para sem erro na tela.
 */
export function textCodePending(root: string): string[] {
  const found: string[] = []
  const files = ['app', 'config', 'plugins']
    .flatMap((dir) => sourceFiles(root, dir, /(?<!\.d)\.[cm]?[jt]sx?$/))
    .filter((path) => !path.includes('/dist/') && !path.startsWith('app/client/'))
  for (const file of files.sort()) {
    const text = readFileSync(join(root, file), 'utf-8')
    if (!text.includes('clientHooks')) continue
    const code = codeOnly(text)
    const calls = [...code.matchAll(TEXT_CODE)]
    for (const match of calls.length > 0 ? calls : code.matchAll(TEXT_CODE_ALIAS)) {
      if (CSRF_PLUGIN.test(text) && CSRF_CALL.test(text.slice(match.index))) continue
      const lineStart = text.lastIndexOf('\n', match.index) + 1
      const lineEnd = text.indexOf('\n', match.index)
      const line = text.slice(lineStart, lineEnd < 0 ? undefined : lineEnd).trim()
      const number = text.slice(0, match.index).split('\n').length
      found.push(`  ${file}:${number}  ${line.length > 100 ? `${line.slice(0, 99)}…` : line}`)
    }
  }
  if (found.length === 0) return []
  return [
    'Código de plugin mandado para o navegador como texto (clientHooks.register) não chega mais lá, e o servidor diz',
    'isso a cada vez que liga. O que cada chamada mandava vira uma função de um módulo do plugin, que o projeto importa:',
    ...found,
    "  Apague a chamada, exporte a função de plugins/<nome>/client e chame-a de um arquivo 'use client' usado em",
    '  app/client/src/pages/_layout.tsx (com RSC_ENABLED=false, importe-a em app/client/src/main.tsx).',
    '  Guia: https://github.com/FluxStackCore/FluxStack/blob/main/LLMD/resources/plugins-external.md#browser-code',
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
