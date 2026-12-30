/**
 * Arquivos do build do cliente (JS, CSS, imagens), nos modos SSR e SPA. O build grava ao lado de cada
 * texto a versão `.br` e `.gz`; aqui só se escolhe qual mandar.
 */
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'fs'
import { extname, join, relative } from 'path'
import { brotliCompressSync, constants, gzipSync } from 'zlib'
import { MIN_BYTES, pickEncoding, plainEtag, type Encoding } from './compression'
import { decodePath } from './path'

const SUFFIX: Record<Encoding, string> = { br: '.br', gzip: '.gz' }
const TEXT_FILES = new Set([
  '.js',
  '.mjs',
  '.css',
  '.html',
  '.json',
  '.svg',
  '.txt',
  '.xml',
  '.map',
  '.webmanifest',
  '.wasm',
])
const PACKED = /\.(br|gz)$/

/** Nome com um código do conteúdo: mudou o conteúdo, mudou o nome. */
const HASHED = /[-.][\w-]{8,}\.\w+$/
const ONE_YEAR = 'public, max-age=31536000, immutable'

/** Fica ao lado da pasta do cliente, e não dentro, para não ser servida. */
const hashedList = (dir: string) => `${dir}.hashed.json`

/**
 * Usado no build. Só o Vite sabe quais nomes ele gerou: `foto-principal.jpg`, posta por alguém em
 * public/assets, parece ter código no nome e pode ser trocada.
 */
export function saveHashedList(dir: string, generated: string[]): void {
  writeFileSync(hashedList(dir), JSON.stringify(generated.filter((name) => HASHED.test(name))))
}

function readHashedList(dir: string): Set<string> {
  const file = hashedList(dir)
  return new Set(existsSync(file) ? (JSON.parse(readFileSync(file, 'utf8')) as string[]) : [])
}

/** Caminhos relativos, com `/`, de tudo que há na pasta. */
function filesIn(dir: string): string[] {
  if (!existsSync(dir)) return []
  return readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => relative(dir, join(entry.parentPath, entry.name)).replaceAll('\\', '/'))
}

/** Usado no build. Compacta ao máximo: é feito uma vez e baixado muitas. */
export function compressFiles(dir: string): { files: number; before: number; after: number } {
  const total = { files: 0, before: 0, after: 0 }
  for (const file of filesIn(dir)) {
    if (PACKED.test(file) || !TEXT_FILES.has(extname(file).toLowerCase())) continue
    const path = join(dir, file)
    const content = readFileSync(path)
    if (content.length < MIN_BYTES) continue
    const br = brotliCompressSync(content, {
      params: { [constants.BROTLI_PARAM_QUALITY]: 11, [constants.BROTLI_PARAM_SIZE_HINT]: content.length },
    })
    const gz = gzipSync(content, { level: 9 })
    if (gz.length > content.length * 0.9) continue
    writeFileSync(path + SUFFIX.br, br)
    writeFileSync(path + SUFFIX.gzip, gz)
    total.files++
    total.before += content.length
    total.after += br.length
  }
  return total
}

interface Asset {
  path: string
  etag: string
  cacheControl: string
  encodings: Encoding[]
}

/** `pathname` como veio no pedido, ainda codificado. */
export type AssetServer = (request: Request, pathname: string) => Response | undefined

/** Lê a pasta uma vez, ao ligar. O que não estava nela não é servido, então não há como sair dela. */
export function createAssetServer(dir: string, { compress = true }: { compress?: boolean } = {}): AssetServer {
  const names = new Set(filesIn(dir))
  const hashed = readHashedList(dir)
  const assets = new Map<string, Asset>()
  for (const name of names) {
    if (PACKED.test(name) && names.has(name.replace(PACKED, ''))) continue
    const path = join(dir, name)
    const { size, mtimeMs } = statSync(path)
    const url = `/${name}`
    assets.set(url, {
      path,
      etag: `${size.toString(36)}-${Math.trunc(mtimeMs).toString(36)}`,
      cacheControl: hashed.has(name) ? ONE_YEAR : name.endsWith('.html') ? 'no-cache' : 'public, max-age=3600',
      encodings: compress ? (['br', 'gzip'] as const).filter((encoding) => names.has(name + SUFFIX[encoding])) : [],
    })
  }

  return (request, pathname) => {
    const asset = assets.get(decodePath(pathname) ?? '')
    if (!asset) return undefined
    // Pedido de um trecho (vídeo, retomada de download) vale para o arquivo como ele é.
    const encoding = request.headers.has('range')
      ? null
      : pickEncoding(request.headers.get('accept-encoding'), asset.encodings)
    const etag = `"${asset.etag}${encoding ? `-${encoding}` : ''}"`
    const headers = new Headers({ 'Cache-Control': asset.cacheControl, ETag: etag })
    if (asset.encodings.length > 0) headers.set('Vary', 'Accept-Encoding')
    if (plainEtag(request.headers.get('if-none-match')) === `"${asset.etag}"`)
      return new Response(null, { status: 304, headers })
    headers.set('Content-Type', Bun.file(asset.path).type)
    if (encoding) headers.set('Content-Encoding', encoding)
    return new Response(Bun.file(encoding ? asset.path + SUFFIX[encoding] : asset.path), { headers })
  }
}
