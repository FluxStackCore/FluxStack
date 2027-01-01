/**
 * O que o servidor pronto precisa ter em node_modules.
 *
 * Quase tudo já está dentro do build. Ficam de fora os pacotes com código nativo e os que o
 * render das páginas importa. Compiladores, ícones e tipos só serviram para montar o build.
 */
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync } from 'fs'
import { builtinModules } from 'module'
import { join, relative, sep } from 'path'
import { installedPackage } from '../utils/installed-package'

interface Manifest {
  name?: string
  version?: string
  dependencies?: Record<string, string>
  peerDependencies?: Record<string, string>
  overrides?: Record<string, unknown>
}

const readManifest = (path: string): Manifest | null =>
  existsSync(path) ? (JSON.parse(readFileSync(path, 'utf-8')) as Manifest) : null

/** O package.json de um pacote instalado. */
const readInstalled = (name: string): Manifest | null => {
  const dir = installedPackage(name)
  return dir ? readManifest(join(dir, 'package.json')) : null
}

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
    // O leitor do Bun recusa a primeira linha de um comando (`#!/usr/bin/env node`).
    for (const { path, kind } of transpiler.scanImports(readFileSync(file, 'utf-8').replace(/^#!.*/, ''))) {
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
    const manifest = readInstalled(name)
    if (!manifest?.version) continue
    versions[name] = manifest.version
    for (const peer of Object.keys(manifest.peerDependencies ?? {})) {
      if (peer in declared && !devOnly.includes(peer)) names.add(peer)
    }
  }
  return Object.fromEntries(Object.entries(versions).sort(([a], [b]) => a.localeCompare(b)))
}

/** Pasta de `dist/` com os pacotes que estão só nesta máquina. */
export const VENDOR_DIR = 'vendor'

/** `file:`, `link:` e `workspace:` apontam para uma pasta que não existe onde a imagem é montada. */
const isLocal = (specifier: unknown): boolean =>
  typeof specifier === 'string' && /^(?:file|link|portal|workspace):|^\.{0,2}\//.test(specifier)

/**
 * As dependências do `dist/package.json`, cada uma vinda de onde veio. Só o nome e a versão mandariam buscar no npm um
 * pacote local ou do GitHub: 404, ou o de outra pessoa com o mesmo nome. Os locais são copiados para `dist/vendor`.
 */
export function runtimeManifest(distDir: string, dirs: string[], devOnly: string[]) {
  const project = readManifest('package.json')
  const declared = project?.dependencies ?? {}
  const overrides = project?.overrides ?? {}
  rmSync(join(distDir, VENDOR_DIR), { recursive: true, force: true })
  // Vazia ou não: os dois Dockerfile a copiam.
  mkdirSync(join(distDir, VENDOR_DIR), { recursive: true })

  // Antes de copiar os locais para dentro de `dist/`: o que eles importam está no package.json de cada um.
  const dependencies = runtimeDependencies(dirs, devOnly)

  const vendor = (name: string): string => {
    const source = installedPackage(name) ?? join('node_modules', name)
    const target = join(distDir, VENDOR_DIR, name)
    cpSync(source, target, {
      recursive: true,
      dereference: true,
      filter: (path) => !relative(source, path).split(sep).includes('node_modules'),
    })
    return `file:./${VENDOR_DIR}/${name}`
  }

  const kept: Record<string, unknown> = {}
  for (const [name, specifier] of Object.entries(overrides)) {
    if (!isLocal(specifier)) kept[name] = specifier
    else if (readInstalled(name)) kept[name] = vendor(name)
  }

  for (const [name, version] of Object.entries(dependencies)) {
    const specifier = declared[name] ?? ''
    if (isLocal(overrides[name])) dependencies[name] = String(kept[name])
    else if (isLocal(specifier)) dependencies[name] = vendor(name)
    else if (specifier.startsWith('npm:')) {
      const real = readInstalled(name)?.name ?? name
      dependencies[name] = `npm:${real}@${version}`
    } else if (/[:/]/.test(specifier)) dependencies[name] = specifier // github:, git+https:, https://...tgz
  }
  return { dependencies, ...(Object.keys(kept).length > 0 && { overrides: kept }) }
}
