/**
 * Junta o `package.json` do projeto com o da versão nova, chave por chave. O merge do Git compara linhas, e uma
 * dependência acrescentada ao lado de outra que mudou de versão já seria um conflito.
 */

import { isJsonObject, type JsonObject } from '../utils/json'

export interface PackageJsonMerge {
  merged: JsonObject
  /** Escolhas que o dono do projeto deve conhecer. */
  notes: string[]
}

const DEPENDENCIES = /^(dependencies|devDependencies|peerDependencies|optionalDependencies)$/

/** O Vitest e o que só serve a ele. */
const VITEST_DEPENDENCY = /^(vitest|@vitest\/.+|jsdom|happy-dom|@testing-library\/.+)$/
const TEST_SCRIPT = /^test(:|$)/

export interface PackageJsonMergeOptions {
  /** O dono tem testes em Vitest: o script de teste e as dependências dele não mudam. */
  keepVitest?: boolean
}

/** O `package.json` sem a versão do modelo, e ela à parte. */
function splitTemplate(pkg: JsonObject): [JsonObject, unknown] {
  if (!isJsonObject(pkg.fluxstack)) return [pkg, undefined]
  const { template, ...choices } = pkg.fluxstack
  return [{ ...pkg, fluxstack: choices }, template]
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)

/** `^1.2.3` → [1, 2, 3]. Endereço de Git, `workspace:` e faixas compostas não se comparam. */
function versionOf(range: unknown): number[] | undefined {
  const match = typeof range === 'string' ? /^[\^~]?(\d+)\.(\d+)\.(\d+)$/.exec(range) : null
  return match?.slice(1).map(Number)
}

function isNewer(range: unknown, than: unknown): boolean | undefined {
  const [a, b] = [versionOf(range), versionOf(than)]
  if (!a || !b) return undefined
  const different = a.findIndex((part, i) => part !== b[i])
  return different >= 0 && (a[different] ?? 0) > (b[different] ?? 0)
}

/**
 * @param base  como o gerador fez o arquivo na versão antiga
 * @param own   como ele está no projeto
 * @param next  como o gerador faz na versão nova
 * @param isUsed se o código do dono importa o pacote
 */
export function mergePackageJson(
  base: JsonObject,
  own: JsonObject,
  next: JsonObject,
  isUsed: (dependency: string) => boolean,
  { keepVitest = false }: PackageJsonMergeOptions = {},
): PackageJsonMerge {
  const notes: string[] = []
  const keptForVitest: string[] = []

  const merge = (from: JsonObject, mine: JsonObject, theirs: JsonObject, section: string): JsonObject => {
    const merged: JsonObject = {}
    for (const key of new Set([...Object.keys(mine), ...Object.keys(theirs)])) {
      const [was, is, will] = [from[key], mine[key], theirs[key]]
      const name = section ? `${section}.${key}` : key
      const dependency = DEPENDENCIES.test(section)
      let chosen = is

      const ofVitest = dependency ? VITEST_DEPENDENCY.test(key) : section === 'scripts' && TEST_SCRIPT.test(key)
      if (isJsonObject(is) && isJsonObject(will)) {
        chosen = merge(isJsonObject(was) ? was : {}, is, will, name)
      } else if (keepVitest && ofVitest && is !== undefined) {
        if (dependency && !same(is, will)) keptForVitest.push(key)
      } else if (same(is, was)) {
        chosen = will
        if (dependency && will === undefined && isUsed(key)) {
          chosen = is
          notes.push(`${key} saiu do FluxStack, mas o seu código o importa: continua em ${section}`)
        }
      } else if (!same(will, was) && !same(is, will)) {
        const newer = dependency && isNewer(will, is)
        if (newer) chosen = will
        const [kept, other] = newer ? ['da versão nova', is] : ['do projeto', will]
        notes.push(`${name}: ficou ${text(chosen)}, ${kept}; a outra era ${text(other)}`)
      }
      if (chosen !== undefined) merged[key] = chosen
    }
    return merged
  }

  const [withoutTemplate, template] = splitTemplate(next)
  const merged = merge(splitTemplate(base)[0], splitTemplate(own)[0], withoutTemplate, '')
  // Diz de que versão são os arquivos, que o upgrade acabou de trocar: não é uma escolha do dono
  if (template !== undefined) {
    merged.fluxstack = { ...(isJsonObject(merged.fluxstack) ? merged.fluxstack : {}), template }
  }
  if (keepVitest) {
    const names = keptForVitest.length > 0 ? ` (${keptForVitest.join(', ')})` : ''
    notes.unshift(`os seus testes usam o Vitest: os scripts de teste e as dependências dele${names} ficam como estão`)
  }
  return { merged, notes }
}

const text = (value: unknown) => (value === undefined ? 'sem a linha' : JSON.stringify(value))
