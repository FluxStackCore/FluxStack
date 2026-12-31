/**
 * Escreve `.fluxstack/routes.d.ts`: os endereços de `pages/`, que dão o tipo `Href` (core/utils/href.ts).
 * O `dev` o refaz a cada página criada ou apagada; o `build`, antes de conferir os tipos.
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, watch, writeFileSync } from 'fs'
import { join } from 'path'
import { fileParts, isPageFile, pageParts } from '../utils/page-files'
import { encodeSegment } from '../utils/page-route'

const PAGES = join('app', 'client', 'src', 'pages')
const FOLDER = '.fluxstack'
const FILE = join(FOLDER, 'routes.d.ts')

const quote = (text: string) => text.replace(/[\\`]|\$\{/g, '\\$&')

/** @param files arquivos de `pages/`, como `blog/[slug].tsx` */
export function routeTypes(files: string[]): string {
  const addresses = files
    .map((file) => fileParts(`/pages/${file.replace(/\\/g, '/')}`))
    .filter(isPageFile)
    .map(pageParts)
    // `preços.tsx`: o link pode vir escrito como na barra de endereços, ou codificado.
    .flatMap((parts) => [parts, parts.map((part) => (part.startsWith('[') ? part : encodeSegment(part)))])
    .map((parts) => `/${parts.map((part) => (part.startsWith('[') ? `\${string}` : quote(part))).join('/')}`)
  const paths = [...new Set(addresses)].sort().map((path) => `\n    | \`${path}\``)
  return `// Gerado a partir de ${PAGES.replace(/\\/g, '/')}. Não edite: o dev e o build o refazem.
interface FluxStackPages {
  path:${paths.join('') || ' never'}
}
`
}

/** Só grava se mudou: o `tsc` do dev recomeça a cada gravação. Desligado, apaga o que houver. */
export function writeRouteTypes(enabled: boolean, root = process.cwd()): void {
  const pages = join(root, PAGES)
  const file = join(root, FILE)
  if (!enabled || !existsSync(pages)) {
    rmSync(file, { force: true })
    return
  }
  const files = readdirSync(pages, { recursive: true, encoding: 'utf8' }).filter((name) => name.endsWith('.tsx'))
  const content = routeTypes(files)
  if (existsSync(file) && readFileSync(file, 'utf8') === content) return
  mkdirSync(join(root, FOLDER), { recursive: true })
  // Fora do Git também num projeto antigo, cujo .gitignore não conhece a pasta.
  writeFileSync(join(root, FOLDER, '.gitignore'), '*\n')
  writeFileSync(file, content)
}

/** Devolve como parar. */
export function watchRouteTypes(enabled: boolean, root = process.cwd()): () => void {
  writeRouteTypes(enabled, root)
  const pages = join(root, PAGES)
  if (!enabled || !existsSync(pages)) return () => {}
  let timer: ReturnType<typeof setTimeout> | undefined
  const watcher = watch(pages, { recursive: true }, () => {
    clearTimeout(timer)
    timer = setTimeout(() => writeRouteTypes(enabled, root), 100)
  })
  return () => {
    clearTimeout(timer)
    watcher.close()
  }
}
