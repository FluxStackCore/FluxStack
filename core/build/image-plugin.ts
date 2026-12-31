/**
 * `import capa from './capa.jpg?image'`: a imagem com as medidas e, no build, em WebP nas larguras
 * de tela mais comuns. Quem mostra é o <Image> (app/client/src/framework/Image.tsx).
 *
 * Quem converte é o `sharp`, que não vem instalado: `bun add -d sharp`. Sem ele o build usa a
 * original e avisa. Em dev nada é convertido.
 */
import { createHash } from 'crypto'
import { existsSync } from 'fs'
import { mkdir, readFile, writeFile } from 'fs/promises'
import { basename, extname, join, relative } from 'path'
import type { Plugin } from 'vite'
import { imageSize } from './image-size'

/** Estes avisos o build mostra (core/build/bundler.ts); o resto da saída do Vite só aparece se ele falha. */
export const NOTICE = '[fluxstack] '

const WIDTHS = [640, 1080, 1920]
const QUALITY = 75
const QUERY = '?image'

/** O pouco que se usa do sharp, para ele não precisar estar instalado. */
interface Picture {
  metadata(): Promise<{
    width: number
    height: number
    hasAlpha?: boolean
    /** Quadros de uma animação. */
    pages?: number
    autoOrient?: { width: number; height: number }
  }>
  rotate(): Picture
  resize(width: number): Picture
  webp(options: { quality: number }): Picture
  toBuffer(): Promise<Uint8Array>
}
export type Sharp = (file: Uint8Array) => Picture

async function installedSharp(): Promise<Sharp | null> {
  const name = 'sharp' // numa variável, o TypeScript não exige o pacote
  try {
    return ((await import(name)) as { default: Sharp }).default
  } catch {
    return null
  }
}

interface Converted {
  width: number
  height: number
  /** Da menor para a maior. Vazia: vale a original. */
  files: { path: string; width: number }[]
  blur?: string
}

/** Converte uma vez: o resultado fica em `cacheDir`, pelo conteúdo da imagem. */
async function convert(file: Uint8Array, name: string, sharp: Sharp, cacheDir: string): Promise<Converted> {
  const key = createHash('sha256').update(`2 ${WIDTHS} ${QUALITY}`).update(file).digest('hex').slice(0, 16)
  const dir = join(cacheDir, key)
  const summary = join(dir, 'image.json')
  // O resumo guarda só os nomes: a pasta do projeto pode mudar de lugar, e o cache do CI vem de outra máquina.
  const inDir = (saved: Converted): Converted => ({
    ...saved,
    files: saved.files.map(({ path, width }) => ({ path: join(dir, path), width })),
  })
  if (existsSync(summary)) return inDir(JSON.parse(await readFile(summary, 'utf8')) as Converted)

  // `rotate()` sem ângulo: aplica o giro que a câmera anotou.
  const meta = await sharp(file).metadata()
  const { width, height } = meta.autoOrient ?? meta
  if ((meta.pages ?? 1) > 1) return { width, height, files: [] } // animação: viraria uma imagem parada
  const webp = (to: number) => sharp(file).rotate().resize(to).webp({ quality: QUALITY }).toBuffer()
  await mkdir(dir, { recursive: true })
  const files: Converted['files'] = []
  // Nunca maior que a original.
  for (const to of new Set(WIDTHS.map((target) => Math.min(target, width)))) {
    const path = `${name}-${to}.webp`
    await writeFile(join(dir, path), await webp(to))
    files.push({ path, width: to })
  }
  const blur = meta.hasAlpha ? {} : { blur: `data:image/webp;base64,${Buffer.from(await webp(8)).toString('base64')}` }
  const result: Converted = { width, height, files, ...blur }
  await writeFile(summary, JSON.stringify(result))
  return inDir(result)
}

export function imagePlugin(root: string, loadSharp = installedSharp): Plugin {
  const cacheDir = join(root, 'node_modules', '.cache', 'fluxstack', 'images')
  let building = false
  let sharp: Promise<Sharp | null> | undefined
  /** A mesma imagem é lida uma vez para cada ambiente (rsc, ssr, client). */
  const running = new Map<string, Promise<Converted>>()
  /** Uma por vez: cada conversão já ocupa vários núcleos e bastante memória. */
  let queue: Promise<unknown> = Promise.resolve()

  async function read(path: string): Promise<Converted> {
    const file = await readFile(path)
    const converter = await (sharp ??= loadSharp())
    const name = basename(path, extname(path))
    if (building && converter && !path.endsWith('.gif')) {
      const turn = queue
        .then(() => convert(file, name, converter, cacheDir))
        .catch((error: unknown) => {
          const reason = error instanceof Error ? error.message : String(error)
          const size = imageSize(file)
          if (!size) throw new Error(`${relative(root, path)}: ${reason}`)
          console.log(`${NOTICE}${relative(root, path)} vai como está: o sharp não a converteu (${reason})`)
          return { ...size, files: [] }
        })
      queue = turn.catch(() => {})
      return turn
    }
    const meta = await converter?.(file).metadata()
    const size = meta ? (meta.autoOrient ?? meta) : imageSize(file)
    if (!size) throw new Error(`${relative(root, path)}: use PNG, JPEG, WebP ou GIF com \`?image\``)
    if (building && !converter) {
      console.log(`${NOTICE}${relative(root, path)} vai como está: para gerar tamanhos menores, bun add -d sharp`)
    }
    return { width: size.width, height: size.height, files: [] }
  }

  return {
    name: 'fluxstack:image',
    enforce: 'pre',
    configResolved({ command }) {
      building = command === 'build'
    },
    async load(id) {
      if (!id.endsWith(QUERY)) return null
      const path = id.slice(0, -QUERY.length)
      this.addWatchFile(path)
      const pending = running.get(path) ?? read(path)
      if (building) running.set(path, pending)
      const { width, height, files, blur } = await pending
      const sources = files.length > 0 ? files : [{ path, width }]
      // Cada arquivo segue o caminho normal do Vite: nome com hash em /assets/ e cache de um ano.
      const imports = sources.map(
        ({ path }, i) => `import f${i} from ${JSON.stringify(`${path.replace(/\\/g, '/')}?url&no-inline`)}`,
      )
      const srcSet = files.map(({ width }, i) => `\${f${i}} ${width}w`).join(', ')
      return [
        ...imports,
        `export default { src: f${sources.length - 1}, srcSet: \`${srcSet}\`, width: ${width}, height: ${height}, blur: ${JSON.stringify(blur)} }`,
      ].join('\n')
    },
  }
}
