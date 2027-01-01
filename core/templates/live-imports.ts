/**
 * O Live num pacote só. Até a 0.14 cada parte era um pacote (`@fluxstack/live-react`); da 0.15 em diante é uma entrada
 * do `@fluxstack/live` (`@fluxstack/live/react`), e os nomes antigos não recebem mais versões.
 */

import { isJsonObject } from '../utils/json'

const ENTRIES = new Map([
  ['@fluxstack/live-client', '@fluxstack/live/client'],
  ['@fluxstack/live-react', '@fluxstack/live/react'],
  ['@fluxstack/live-vue', '@fluxstack/live/vue'],
  ['@fluxstack/live-elysia', '@fluxstack/live/elysia'],
  ['@fluxstack/live-express', '@fluxstack/live/express'],
  ['@fluxstack/live-fastify', '@fluxstack/live/fastify'],
  ['@fluxstack/live-redis', '@fluxstack/live/redis'],
  ['@fluxstack/live-cli', '@fluxstack/live/cli'],
  ['@fluxstack/spatial-room', '@fluxstack/live/spatial'],
])

/** O nome entre aspas, com o que vier depois da barra: `'@fluxstack/live-client/testing'`. */
const QUOTED = new RegExp(`(['"\`])(${[...ENTRIES.keys()].join('|')})((?:/[\\w./-]+)?)\\1`, 'g')

/** Troca os nomes em todo lugar que os escreve por extenso: `import`, `import()`, `require`, `vi.mock`. */
export const renameLiveImports = (code: string): string =>
  code.replace(QUOTED, (_, quote: string, name: string, rest: string) => `${quote}${ENTRIES.get(name)}${rest}${quote}`)

/** O `package.json` já pede o Live que tem tudo dentro. */
export function hasSingleLive(pkg: unknown): boolean {
  const range = isJsonObject(pkg) && isJsonObject(pkg.dependencies) ? pkg.dependencies['@fluxstack/live'] : undefined
  const [, major, minor] = /^[\^~]?(\d+)\.(\d+)\./.exec(String(range)) ?? []
  return major !== undefined && (Number(major) > 0 || Number(minor) >= 15)
}

export const isOldLiveName = (name: string): boolean => ENTRIES.has(name)

/** Tira do `package.json` os pacotes que viraram entradas do `@fluxstack/live`. Devolve o que dizer ao dono. */
export function dropOldLiveNames(pkg: unknown): string[] {
  if (!isJsonObject(pkg)) return []
  const gone = new Set<string>()
  for (const section of [pkg.dependencies, pkg.devDependencies, pkg.optionalDependencies, pkg.overrides]) {
    if (!isJsonObject(section)) continue
    for (const name of Object.keys(section)) {
      if (!isOldLiveName(name)) continue
      delete section[name]
      gone.add(name)
    }
  }
  return [...gone].map((name) => `${name} saiu: agora é ${ENTRIES.get(name)}, do pacote @fluxstack/live`)
}
