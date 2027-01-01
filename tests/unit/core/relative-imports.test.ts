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

/** Os apelidos do tsconfig.json que levam a arquivos do projeto. Os de `../fluxstack-live` são pacotes do npm. */
function projectAliases(): string[] {
  const { config } = ts.readConfigFile(join(ROOT, 'tsconfig.json'), ts.sys.readFile) as {
    config: { compilerOptions: { paths: Record<string, string[]> } }
  }
  return Object.entries(config.compilerOptions.paths)
    .filter(([, targets]) => targets.some((target) => target.startsWith('./') && !target.startsWith('./core/')))
    .map(([alias]) => alias)
}

/** `@server/*` vale para `@server/auth` e para `@server`. */
const uses = (alias: string, name: string) =>
  alias.endsWith('/*') ? name.startsWith(alias.slice(0, -1)) || name === alias.slice(0, -2) : name === alias

/** Os imports do core que `wrong` acusa, como `core/dev/start.ts: ../../app/server/index`. */
const imports = (wrong: (name: string, file: string) => boolean) =>
  files(join(ROOT, 'core'))
    .flatMap((file) =>
      specifiers(file)
        .filter((name) => wrong(name, file))
        .map((name) => `${relative(ROOT, file).replaceAll('\\', '/')}: ${name}`),
    )

it('o core não importa arquivo do projeto por apelido', () => {
  const aliases = projectAliases()
  expect(aliases).toEqual(expect.arrayContaining(['@/*', '@server/*', '@client/*', '@app/*', '@shared/*', '@config', '@config/*']))
  expect(imports((name) => aliases.some((alias) => uses(alias, name)))).toEqual([])
})

it('o core não importa arquivo de fora dele por caminho relativo', () => {
  const core = join(ROOT, 'core') + sep
  expect(
    imports((name, file) => name.startsWith('.') && !(resolve(dirname(file), name) + sep).startsWith(core)),
  ).toEqual([])
})

// O gerador e o `upgrade` saem em `create-fluxstack`, e não no pacote do framework (`files` de core/package.json): um
// `import` no topo deles impediria a linha de comando de abrir num projeto com o framework em node_modules.
it('fora de core/templates, nenhum arquivo importa o gerador ao carregar', () => {
  const templates = join(ROOT, 'core', 'templates') + sep
  const wrong = files(join(ROOT, 'core'))
    .filter((file) => !file.startsWith(templates))
    .flatMap((file) =>
      ts
        .createSourceFile(file, readFileSync(file, 'utf-8'), ts.ScriptTarget.Latest)
        .statements.filter((node) => ts.isImportDeclaration(node) || ts.isExportDeclaration(node))
        .filter((node) => !(ts.isImportDeclaration(node) ? node.importClause?.isTypeOnly : node.isTypeOnly))
        .flatMap(({ moduleSpecifier }) =>
          moduleSpecifier && ts.isStringLiteralLike(moduleSpecifier) ? [moduleSpecifier.text] : [],
        )
        .filter((name) => name.startsWith('.') && resolve(dirname(file), name).startsWith(templates))
        .map((name) => `${relative(ROOT, file).replaceAll('\\', '/')}: ${name}`),
    )
  expect(wrong).toEqual([])
})
