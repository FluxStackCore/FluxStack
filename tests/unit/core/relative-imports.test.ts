// O core não pode depender de onde está: dentro dele, um arquivo acha o outro por caminho relativo, e não pelo
// apelido `@core/*` do tsconfig.json do projeto (FluxStackCore/FluxStack#116). Texto de modelo, que vira arquivo
// do projeto criado, não conta: só os imports de verdade, lidos pelo TypeScript.
import { readdirSync, readFileSync, statSync } from 'fs'
import { dirname, join, relative, resolve } from 'path'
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

/** Todo lugar em que o arquivo nomeia outro módulo: import, export, `import()`, `typeof import()` e `require()`. */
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

// A configuração do framework mora em core/config/system. Nem pelo apelido `@config`, nem saindo de core/ por
// caminho relativo: a pasta config/ é do projeto, e o core não pode precisar dela.
it('dentro de core/, nenhum import chega à pasta config/ do projeto', () => {
  const projectConfig = join(ROOT, 'config')
  const reaches = (file: string, name: string) =>
    /^@\/?config(\/|$)/.test(name) ||
    (name.startsWith('.') && !relative(projectConfig, resolve(dirname(file), name)).startsWith('..'))
  const found = files(join(ROOT, 'core')).flatMap((file) =>
    specifiers(file)
      .filter((name) => reaches(file, name))
      .map((name) => `${relative(ROOT, file).replaceAll('\\', '/')}: ${name}`),
  )
  expect(found).toEqual([])
})
