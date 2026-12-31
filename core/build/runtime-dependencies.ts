/**
 * O que o servidor pronto precisa ter em node_modules.
 *
 * Quase tudo já está dentro do build. Ficam de fora os pacotes com código nativo e os que o
 * render das páginas importa. Compiladores, ícones e tipos só serviram para montar o build.
 */
import { existsSync, readdirSync, readFileSync } from 'fs'
import { builtinModules } from 'module'
import { join } from 'path'

interface Manifest {
  version?: string
  dependencies?: Record<string, string>
  peerDependencies?: Record<string, string>
}

const readManifest = (path: string): Manifest | null =>
  existsSync(path) ? (JSON.parse(readFileSync(path, 'utf-8')) as Manifest) : null

const scripts = (dir: string): string[] =>
  existsSync(dir)
    ? readdirSync(dir, { withFileTypes: true, recursive: true })
        .filter((entry) => entry.isFile() && /\.m?js$/.test(entry.name))
        .map((entry) => join(entry.parentPath, entry.name))
    : []

/**
 * @param dirs pastas com o código que roda no servidor
 * @param devOnly pacotes que o código cita, mas só carrega em desenvolvimento
 * @returns nome → versão exata instalada
 */
export function runtimeDependencies(dirs: string[], devOnly: string[]): Record<string, string> {
  const transpiler = new Bun.Transpiler({ loader: 'js' })
  const names = new Set<string>()
  for (const file of dirs.flatMap(scripts)) {
    for (const { path, kind } of transpiler.scanImports(readFileSync(file, 'utf-8'))) {
      if (!/^(@[\w.-]+\/)?[\w.-]+(\/|$)/.test(path) || path.startsWith('.')) continue
      const name = path
        .split('/')
        .slice(0, path.startsWith('@') ? 2 : 1)
        .join('/')
      if (name === 'bun' || builtinModules.includes(name)) continue
      // Um `import` no topo é carregado ao ligar: sem o pacote o servidor nem sobe, esteja ele na lista ou não
      // (React Email com `<Tailwind>` importa o `tailwindcss`). Só o `import()` pode ficar para o desenvolvimento.
      if (kind === 'import-statement' || !devOnly.includes(name)) names.add(name)
    }
  }

  const declared = readManifest('package.json')?.dependencies ?? {}
  const versions: Record<string, string> = {}
  // O Set cresce durante o laço: um peer pode pedir outro.
  for (const name of names) {
    const manifest = readManifest(join('node_modules', name, 'package.json'))
    if (!manifest?.version) continue
    versions[name] = manifest.version
    for (const peer of Object.keys(manifest.peerDependencies ?? {})) {
      if (peer in declared && !devOnly.includes(peer)) names.add(peer)
    }
  }
  return Object.fromEntries(Object.entries(versions).sort(([a], [b]) => a.localeCompare(b)))
}
