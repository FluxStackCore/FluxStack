import { existsSync } from 'fs'
import { dirname, join } from 'path'

/**
 * A pasta de um pacote instalado, procurada como o import procura: na `node_modules` de `from` e nas de cima. Num monorepo
 * (`workspaces`), a do projeto pode nem existir.
 */
export function installedPackage(name: string, from = process.cwd()): string | undefined {
  const dir = join(from, 'node_modules', name)
  if (existsSync(join(dir, 'package.json'))) return dir
  const parent = dirname(from)
  return parent === from ? undefined : installedPackage(name, parent)
}
