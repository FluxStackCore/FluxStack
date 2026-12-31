import { readdirSync, readFileSync } from 'fs'
import { join } from 'path'
import type { Place } from './types'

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
