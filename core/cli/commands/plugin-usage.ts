import { existsSync, readdirSync, readFileSync } from 'fs'
import { join } from 'path'

/** Arquivos de `dir` que importam o pacote, ou um subcaminho dele. */
export function filesUsing(packageName: string, dir: string): string[] {
  if (!existsSync(dir)) return []
  return readdirSync(dir, { withFileTypes: true, recursive: true })
    .filter((entry) => entry.isFile() && /\.tsx?$/.test(entry.name) && !entry.parentPath.includes('node_modules'))
    .map((entry) => join(entry.parentPath, entry.name))
    .filter((file) => {
      const source = readFileSync(file, 'utf-8')
      return [`'${packageName}'`, `"${packageName}"`, `'${packageName}/`, `"${packageName}/`].some((name) =>
        source.includes(name),
      )
    })
    .sort()
}
