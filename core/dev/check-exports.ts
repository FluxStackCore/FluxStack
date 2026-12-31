/**
 * Import de um nome que o arquivo não exporta, e página sem `export default`. O build recusa; no dev o Vite deixa
 * passar, o nome vira `undefined` e o React reclama sem dizer de qual arquivo.
 */
import { readFileSync, statSync } from 'fs'
import { parseSync, type Plugin } from 'vite'
import { fileParts, isPageFile } from '../utils/page-files'
import { isProjectFile, relativePath } from './stack'

const SCRIPT = /\.[jt]sx?$/

/** Os nomes que o arquivo exporta; null se ele repassa os de outro (`export *`). */
function exportedNames(file: string, code: string): Set<string> | null {
  const names = new Set<string>()
  const { staticExports } = parseSync(file, code).module
  for (const { importName, exportName } of staticExports.flatMap(({ entries }) => entries)) {
    if (exportName.kind === 'None' && importName.kind !== 'None') return null
    names.add(exportName.kind === 'Default' ? 'default' : (exportName.name ?? ''))
  }
  return names
}

export function checkExportsPlugin(root: string): Plugin {
  const known = new Map<string, { changedAt: number; names: Set<string> | null }>()

  function namesOf(file: string): Set<string> | null {
    const changedAt = statSync(file).mtimeMs
    const last = known.get(file)
    if (last?.changedAt === changedAt) return last.names
    const names = exportedNames(file, readFileSync(file, 'utf8'))
    known.set(file, { changedAt, names })
    return names
  }

  return {
    name: 'fluxstack:check-exports',
    apply: 'serve',
    enforce: 'pre',
    async transform(code, id) {
      const path = relativePath(root, id)
      if (id.includes('?') || !SCRIPT.test(id) || !isProjectFile(path)) return null
      const { module, errors } = parseSync(id, code)
      if (errors.length > 0) return null // quem conta é o Vite

      const fail = (message: string, start: number, whatToDo: string): never => {
        const before = code.slice(0, start).split('\n')
        const column = (before.at(-1)?.length ?? 0) + 1
        return this.error(`${message}\n    em ${path}:${before.length}:${column}\nO que fazer: ${whatToDo}`)
      }

      const [, page] = /^app\/client\/src\/(pages\/.+\.tsx)$/.exec(path) ?? []
      if (page && isPageFile(fileParts(page)) && !exportedNames(id, code)?.has('default')) {
        fail(
          `${path} é uma página e não tem \`export default\`.`,
          0,
          'exporte o componente da página com `export default function Pagina() { ... }`.',
        )
      }

      for (const { moduleRequest, entries } of module.staticImports) {
        const wanted = entries.filter(({ isType, importName }) => !isType && importName.kind !== 'NamespaceObject')
        if (wanted.length === 0) continue
        const target = await this.resolve(moduleRequest.value, id)
        if (!target || !SCRIPT.test(target.id) || !isProjectFile(relativePath(root, target.id))) continue
        const file = relativePath(root, target.id)
        // Código do servidor numa tela é outro erro, e mais sério: quem conta é o boundary-plugin.
        if (this.environment.name !== 'rsc' && /^(?:app\/server|config|core\/config)\//.test(file)) continue
        const names = namesOf(target.id)
        const missing =
          names &&
          wanted.find(({ importName: { kind, name } }) => !names.has(kind === 'Default' ? 'default' : (name ?? '')))
        if (!missing) continue
        const { name } = missing.importName
        fail(
          `${file} não exporta ${name ? `\`${name}\`` : 'um `default`'}.`,
          missing.localName.start ?? 0,
          `ele exporta ${[...names].map((known) => `\`${known}\``).join(', ') || 'nada'}. ` +
            'Um nome entra com chaves, import { Nome }, e o `default`, sem elas.',
        )
      }
      return null
    },
  }
}
