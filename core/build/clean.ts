import { existsSync, lstatSync, realpathSync, rmSync } from 'fs'
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'path'

/** Pastas do projeto que nunca são saída de build. */
const SOURCE_DIRS = new Set(['app', 'config', 'core', 'node_modules', 'plugins', 'public', 'uploads', '.git'])

/**
 * Apaga a pasta de saída do build. Só apaga o que está dentro do projeto e não é a raiz, uma pasta
 * de código ou um link; nesses casos não mexe em nada e devolve o motivo.
 */
export function cleanOutDir(outDir: string, root = process.cwd()): string | null {
  const target = resolve(root, outDir)
  if (!existsSync(target)) return null
  if (lstatSync(target).isSymbolicLink()) return `${outDir} é um link`

  // Caminhos reais: um link no meio do caminho poderia levar para fora do projeto.
  const real = join(realpathSync(dirname(target)), basename(target))
  const inside = relative(realpathSync(root), real)
  if (inside === '' || inside === '..' || inside.startsWith(`..${sep}`) || isAbsolute(inside)) {
    return `${outDir} não é uma pasta dentro do projeto`
  }
  if (SOURCE_DIRS.has((inside.split(sep)[0] ?? '').toLowerCase())) return `${outDir} fica dentro de uma pasta de código`

  rmSync(target, { recursive: true, force: true })
  return null
}
