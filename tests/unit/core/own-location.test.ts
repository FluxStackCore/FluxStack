// O core não pode depender de onde está: hoje é a pasta `core/` do projeto, amanhã `node_modules/fluxstack`
// (FluxStackCore/FluxStack#116). Duas coisas quebram na mudança, e nenhuma aparece enquanto ele está no projeto:
//   - achar a pasta do projeto subindo a partir do próprio arquivo: ela é `process.cwd()`;
//   - achar um arquivo do framework a partir da pasta do projeto (`'core/dev/start.ts'`): ele é vizinho do módulo.
// `core/templates` fica de fora: o gerador e o `upgrade` saem em `create-fluxstack`, e o assunto deles é a pasta
// `core/` que copiam para o projeto.
import { existsSync, readdirSync, readFileSync, statSync } from 'fs'
import { dirname, join, relative, resolve, sep } from 'path'
import ts from 'typescript'
import { expect, it } from 'vitest'

const ROOT = join(import.meta.dirname, '../../..')
const CORE = join(ROOT, 'core')

/** Usos conferidos à mão, que as regras abaixo não sabem reconhecer: `arquivo: começo do aviso`, com o motivo. */
const ALLOWED = [
  // Só pergunta se este código está dentro de um pacote montado; não acha arquivo nenhum.
  'core/server/live/registry.ts: import.meta.url tem de estar direto',
  // O endereço do JavaScript desta aba, no navegador: não é lugar de arquivo nenhum.
  'core/client/framework/version.ts: import.meta.url tem de estar direto',
  // Apaga a sobra das listas que até a 1.26 eram geradas no core/ do projeto. Com o core em node_modules, não acha nada.
  "core/build/live-files.ts: join(root, 'core', 'server', 'live', `auto-generated-",
]
const allowed = (message: string) => ALLOWED.some((entry) => message.replace(/:\d+:/, ':').startsWith(entry))

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name)
    if (statSync(path).isDirectory())
      return name === 'node_modules' || path === join(CORE, 'templates') ? [] : files(path)
    return /\.tsx?$/.test(name) ? [path] : []
  })
}

const sources = files(CORE).map((file) => ({
  name: relative(ROOT, file).replaceAll('\\', '/'),
  file,
  source: ts.createSourceFile(file, readFileSync(file, 'utf-8'), ts.ScriptTarget.Latest, true),
}))

function each(source: ts.SourceFile, visit: (node: ts.Node) => void): void {
  const walk = (node: ts.Node): void => {
    visit(node)
    ts.forEachChild(node, walk)
  }
  walk(source)
}

const at = (name: string, node: ts.Node) =>
  `${name}:${node.getSourceFile().getLineAndCharacterOfPosition(node.getStart()).line + 1}`

const isImportMeta = (node: ts.Node): node is ts.PropertyAccessExpression =>
  ts.isPropertyAccessExpression(node) &&
  ts.isMetaProperty(node.expression) &&
  node.expression.keywordToken === ts.SyntaxKind.ImportKeyword

const OWN_PLACE = ['dirname', 'dir', 'filename', 'path', 'file', 'url']

/** `const { dirname } = import.meta` ou `import.meta['dirname']`: daí em diante ninguém confere o uso. */
function isWholeMeta(node: ts.Node): boolean {
  if (!ts.isMetaProperty(node) || node.keywordToken !== ts.SyntaxKind.ImportKeyword || isImportMeta(node.parent))
    return false
  // `(import.meta as { hot?: unknown }).hot` só lê um campo, e não é o lugar do arquivo.
  let user = node.parent
  while (ts.isAsExpression(user) || ts.isParenthesizedExpression(user)) user = user.parent
  return !(ts.isPropertyAccessExpression(user) && !OWN_PLACE.includes(user.name.text))
}

/** O lugar do próprio arquivo, em qualquer das formas que o Bun aceita. */
const isOwnPlace = (node: ts.Node) =>
  (isImportMeta(node) && OWN_PLACE.includes(node.name.text)) ||
  (ts.isIdentifier(node) &&
    ['__dirname', '__filename'].includes(node.text) &&
    !(ts.isPropertyAccessExpression(node.parent) && node.parent.name === node))

const inside = (path: string) => path === CORE || path.startsWith(CORE + sep)

/**
 * Os pedaços de caminho escritos depois do lugar do arquivo, nas duas formas que dá para conferir:
 * `join(import.meta.dirname, 'a', 'b')` e `new URL('a/b', import.meta.url)`. `whole`: não há pedaço calculado depois.
 */
function pathFrom(node: ts.PropertyAccessExpression): { parts: string[]; whole: boolean } | null {
  const user = node.parent
  if (node.name.text === 'url' && ts.isNewExpression(user) && user.expression.getText() === 'URL') {
    const [path, base] = user.arguments ?? []
    return base === node && path && ts.isStringLiteralLike(path) ? { parts: [path.text], whole: true } : null
  }
  if (node.name.text !== 'dirname' || !ts.isCallExpression(user) || !user.arguments.includes(node)) return null
  const after = user.arguments.slice(user.arguments.indexOf(node) + 1)
  const parts = after.filter(ts.isStringLiteralLike).map((part) => part.text)
  const literal = after.findIndex((part) => !ts.isStringLiteralLike(part))
  return literal === -1 ? { parts, whole: true } : { parts: parts.slice(0, literal), whole: false }
}

it('o lugar do próprio arquivo só serve para achar outro arquivo do core', () => {
  const wrong: string[] = []
  for (const { name, file, source } of sources) {
    each(source, (node) => {
      if (isWholeMeta(node)) wrong.push(`${at(name, node)}: use import.meta.<campo>, direto: ${node.parent.getText()}`)
      if (!isOwnPlace(node)) return
      // Guardado numa variável, ninguém confere para onde o caminho vai.
      const path = isImportMeta(node) ? pathFrom(node) : null
      if (!path) {
        wrong.push(`${at(name, node)}: ${node.getText()} tem de estar direto no join(import.meta.dirname, ...)`)
        return
      }
      const target = resolve(dirname(file), ...path.parts)
      const written = node.parent.getText()
      if (!inside(target)) wrong.push(`${at(name, node)}: ${written} sai do core. A pasta do projeto é process.cwd()`)
      else if (path.whole && !existsSync(target)) wrong.push(`${at(name, node)}: ${written} não existe`)
    })
  }
  expect(wrong.filter((message) => !allowed(message))).toEqual([])
})

it('nenhum caminho em texto entra em core/ a partir da pasta do projeto', () => {
  const wrong: string[] = []
  for (const { name, source } of sources) {
    each(source, (node) => {
      // `${root}/core/x`: o pedaço depois do valor também conta.
      const isRest = ts.isTemplateMiddle(node) || ts.isTemplateTail(node)
      const text = ts.isStringLiteralLike(node) || ts.isTemplateHead(node) || isRest ? node.text : null
      if (text === null) return
      const isPath = (isRest ? /^\/core\// : /^(?:\.{0,2}\/)*core\//).test(text)
      const isPart =
        text === 'core' &&
        ts.isCallExpression(node.parent) &&
        /\b(?:join|resolve)$/.test(node.parent.expression.getText())
      if (isPath || isPart) wrong.push(`${at(name, node)}: ${node.parent.getText().slice(0, 80)}`)
    })
  }
  expect(
    wrong.filter((message) => !allowed(message)),
    'um arquivo do framework é vizinho do módulo: join(import.meta.dirname, ...)',
  ).toEqual([])
})
