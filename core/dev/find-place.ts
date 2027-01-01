import { existsSync, readdirSync, readFileSync } from 'fs'
import { dirname, join, relative } from 'path'
import type { Place } from './types'

/** O arquivo a que um import leva, com os apelidos do tsconfig.json do projeto; undefined se a nenhum. */
function importTarget(specifier: string, importer: string): string | undefined {
  try {
    return typeof Bun === 'undefined' ? undefined : Bun.resolveSync(specifier, dirname(importer))
  } catch {
    return undefined
  }
}

const placeAt = (code: string, index: number, file: string): Place => {
  const before = code.slice(0, index).split('\n')
  return { file, line: before.length, column: (before.at(-1)?.length ?? 0) + 1 }
}

/**
 * Onde `file` importa `specifier`, e o nome inteiro do import. O Bun conta `@config/system/loja.config` como pacote, e a
 * mensagem dele traz só `@config/system`: havendo mais de um que comece assim, é o que não leva a arquivo nenhum.
 */
export function brokenImport(root: string, file: string, specifier: string): { specifier: string; place: Place } {
  const path = join(root, file)
  const code = existsSync(path) ? readFileSync(path, 'utf8') : ''
  const found = [...code.matchAll(/(['"])([^'"\n]+)\1/g)].map(({ index, 2: text = '' }) => ({ index, text }))
  const longer = found.filter(({ text }) => text.startsWith(`${specifier}/`))
  const wanted =
    found.find(({ text }) => text === specifier) ??
    longer.find(({ text }) => importTarget(text, path) === undefined) ??
    longer[0]
  return { specifier: wanted?.text ?? specifier, place: placeAt(code, wanted?.index ?? 0, file) }
}

/** Nas pastas que o servidor carrega, e nesta ordem. */
const CODE_FOLDERS = ['app/server', 'config', 'plugins', 'app']
const NAMED_IMPORT = /\b(?:import|export)\s+(?!type\b)[^'";{]*\{([^}]*)\}\s*from\s*['"]([^'"]+)['"]/g

/** Quem importa `name` de `module` (o arquivo, ou o que está escrito no import): o Bun só diz de onde o nome não saiu. */
export function importerPlace(root: string, name: string, module: string): Place | undefined {
  const isName = new RegExp(`(?:^|[,\\s])(?<!\\btype\\s+)${name.replace(/\$/g, '\\$')}(?=[\\s,]|$)`)
  for (const folder of CODE_FOLDERS) {
    if (!existsSync(join(root, folder))) continue
    for (const entry of readdirSync(join(root, folder), { recursive: true, encoding: 'utf8' })) {
      if (!/\.tsx?$/.test(entry) || /(?:^|[\\/])(?:node_modules|dist)[\\/]/.test(entry)) continue
      const path = join(root, folder, entry)
      const code = readFileSync(path, 'utf8')
      if (!code.includes(name)) continue
      for (const { 0: text, 1: names = '', 2: specifier = '', index } of code.matchAll(NAMED_IMPORT)) {
        const at = isName.exec(names)
        if (!at) continue
        // Só o erro de quem reexporta traz o nome do módulo como está escrito.
        const target = specifier === module && text.startsWith('export') ? module : importTarget(specifier, path)
        if (!target || relative(target, module) !== '') continue
        const start = index + text.indexOf('{') + 1 + at.index + at[0].indexOf(name)
        return placeAt(code, start, `${folder}/${entry.replace(/\\/g, '/')}`)
      }
    }
  }
  return undefined
}

/** A declaração que resolve cada recusa. */
const DECLARATION: Record<string, RegExp> = {
  ACTION_NOT_CALLABLE: /static publicActions\b/,
  PROPERTY_REJECTED: /static updatableFields\b/,
  INVALID_PAYLOAD: /static actionSchemas\b/,
  ROOM: /\$room\(/,
}

/** Onde mexer no arquivo do Live Component; undefined se a classe não for achada. */
export function livePlace(root: string, component: string, code: string): Place | undefined {
  // O nome vem do navegador.
  if (!/^\w+$/.test(component)) return undefined
  const isClass = new RegExp(`class ${component}\\b|componentName\\s*=\\s*['"]${component}['"]`)
  const folder = join(root, 'app/server/live')
  for (const name of readdirSync(folder, { recursive: true, encoding: 'utf8' })) {
    if (!name.endsWith('.ts') || name.startsWith('auto-generated')) continue
    const lines = readFileSync(join(folder, name), 'utf8').split('\n')
    const start = lines.findIndex((line) => isClass.test(line))
    if (start < 0) continue
    const declared = DECLARATION[code]
    const index = declared ? lines.findIndex((line, i) => i >= start && declared.test(line)) : -1
    const line = index < 0 ? start : index
    const column = (lines[line]?.search(/\S/) ?? 0) + 1
    return { file: `app/server/live/${name.replace(/\\/g, '/')}`, line: line + 1, column }
  }
  return undefined
}

/** `app.get('/lista', ...)` de um arquivo com `prefix: '/users'`, para a rota `/api/users/lista`. */
export function routePlace(root: string, method: string, route: string): Place | undefined {
  const folder = join(root, 'app/server/routes')
  for (const name of readdirSync(folder, { recursive: true, encoding: 'utf8' })) {
    if (!name.endsWith('.ts')) continue
    const code = readFileSync(join(folder, name), 'utf8')
    const prefix = /prefix:\s*'([^']+)'/.exec(code)?.[1] ?? ''
    const at = route.lastIndexOf(prefix)
    const path = route.slice(at + prefix.length) || '/'
    const declared = [`'${path}'`, ...(path === '/' ? ["''"] : [])]
    const found = [...code.matchAll(/\.(\w+)\(\s*('[^']*')/g)].find(
      ([, verb, address = '']) => verb === method.toLowerCase() && declared.includes(address),
    )
    if (at < 0 || !prefix || !found) continue
    return {
      file: `app/server/routes/${name.replace(/\\/g, '/')}`,
      line: code.slice(0, found.index).split('\n').length,
      column: 1,
    }
  }
  return undefined
}
