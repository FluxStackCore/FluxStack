// O core não pode depender de onde está: dentro dele, um arquivo acha o outro por caminho relativo, e não pelo
// apelido `@core/*` do tsconfig.json do projeto (FluxStackCore/FluxStack#116). Texto de modelo, que vira arquivo
// do projeto criado, não conta: só os imports de verdade, lidos pelo TypeScript.
// Pela mesma razão, ele não importa arquivo do projeto: nem pelos outros apelidos, nem saindo de core/ com `../`.
// O que ele precisa de lá, carrega ao rodar, pelo caminho a partir da pasta do projeto (core/utils/project.ts).
import { readdirSync, readFileSync, statSync } from 'fs'
import { dirname, join, relative, resolve, sep } from 'path'
import ts from 'typescript'
import { expect, it } from 'vitest'

const ROOT = join(import.meta.dirname, '../../..')

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name)
    if (statSync(path).isDirectory()) return name === 'node_modules' ? [] : files(path)
    return /\.tsx?$/.test(name) ? [path] : []
  })
}

/** Todo lugar em que o arquivo nomeia outro módulo: import, export, `import()`, `typeof import()` e as formas de `require()`. */
function specifiers(file: string): string[] {
  const source = ts.createSourceFile(file, readFileSync(file, 'utf-8'), ts.ScriptTarget.Latest, true)
  const found: string[] = []
  const visit = (node: ts.Node): void => {
    const named =
      ts.isImportDeclaration(node) || ts.isExportDeclaration(node)
        ? node.moduleSpecifier
        : ts.isCallExpression(node) &&
            (node.expression.kind === ts.SyntaxKind.ImportKeyword ||
              (ts.isIdentifier(node.expression) && node.expression.text === 'require'))
          ? node.arguments[0]
          : ts.isImportTypeNode(node) && ts.isLiteralTypeNode(node.argument)
            ? node.argument.literal
            : ts.isExternalModuleReference(node)
              ? node.expression
              : undefined
    if (named && ts.isStringLiteralLike(named)) found.push(named.text)
    ts.forEachChild(node, visit)
  }
  visit(source)
  return found
}

it('dentro de core/, nenhum import usa o apelido @core', () => {
  const byAlias = files(join(ROOT, 'core')).flatMap((file) =>
    specifiers(file)
      .filter((name) => /^@\/?core(\/|$)/.test(name))
      .map((name) => `${relative(ROOT, file).replaceAll('\\', '/')}: ${name}`),
  )
  expect(byAlias).toEqual([])
})

/** Sai quando `config/system` for para dentro do core (#116, etapa 2). */
const STILL_FROM_THE_PROJECT = ['@config', '@config/*']

/** As listas do Live, geradas dentro de core/ e fora do Git: saem daqui para `.fluxstack/` (#116, etapa 1, item b). */
const GENERATED = /[\\/]core[\\/]server[\\/]live[\\/]auto-generated-[\w-]+\.ts$/

/** Os apelidos do tsconfig.json que levam a arquivos do projeto. Os de `../fluxstack-live` são pacotes do npm. */
function projectAliases(): string[] {
  const { config } = ts.readConfigFile(join(ROOT, 'tsconfig.json'), ts.sys.readFile) as {
    config: { compilerOptions: { paths: Record<string, string[]> } }
  }
  return Object.entries(config.compilerOptions.paths)
    .filter(
      ([alias, targets]) =>
        targets.some((target) => target.startsWith('./')) && !STILL_FROM_THE_PROJECT.includes(alias),
    )
    .map(([alias]) => alias)
}

/** `@server/*` vale para `@server/auth` e para `@server`. */
const uses = (alias: string, name: string) =>
  alias.endsWith('/*') ? name.startsWith(alias.slice(0, -1)) || name === alias.slice(0, -2) : name === alias

/** Os imports do core que `wrong` acusa, como `core/dev/start.ts: ../../app/server/index`. */
const imports = (wrong: (name: string, file: string) => boolean) =>
  files(join(ROOT, 'core'))
    .filter((file) => !GENERATED.test(file))
    .flatMap((file) =>
      specifiers(file)
        .filter((name) => wrong(name, file))
        .map((name) => `${relative(ROOT, file).replaceAll('\\', '/')}: ${name}`),
    )

it('o core não importa arquivo do projeto por apelido', () => {
  const aliases = projectAliases()
  expect(aliases).toEqual(expect.arrayContaining(['@/*', '@server/*', '@client/*', '@app/*', '@shared/*']))
  expect(imports((name) => aliases.some((alias) => uses(alias, name)))).toEqual([])
})

it('o core não importa arquivo de fora dele por caminho relativo', () => {
  const core = join(ROOT, 'core') + sep
  expect(
    imports((name, file) => name.startsWith('.') && !(resolve(dirname(file), name) + sep).startsWith(core)),
  ).toEqual([])
})
