// FluxStack Static Files Plugin - Serve Public Files & Uploads

import type { Context } from 'elysia'
import { mkdir } from 'fs/promises'
import { resolve, extname, basename, join, sep } from 'path'
import type { Plugin, PluginContext } from '../../plugins/types'
import { isExactPath } from '../http/exact-path'
import { decodePath } from '../http/path'
import { pluginsConfig } from '../../config/system/index'

/** MIME types that should force a download instead of rendering inline */
const DANGEROUS_MIME_TYPES = new Set([
  'application/x-msdownload',
  'application/x-executable',
  'application/x-sharedlib',
  'application/x-mach-binary',
  'application/x-dosexec',
  'application/x-httpd-php',
  'application/java-archive',
  'application/x-sh',
  'application/x-csh',
  'application/x-bat',
])

/** File extensions that should always force a download */
const DANGEROUS_EXTENSIONS = new Set([
  '.exe',
  '.dll',
  '.bat',
  '.cmd',
  '.com',
  '.msi',
  '.sh',
  '.csh',
  '.bash',
  '.ps1',
  '.vbs',
  '.wsf',
  '.php',
  '.jsp',
  '.asp',
  '.aspx',
  '.py',
  '.rb',
  '.pl',
  '.jar',
  '.war',
  '.class',
  '.scr',
  '.pif',
  '.hta',
  '.svg', // SVG can contain embedded scripts
])

/** O navegador executa script destes: enviados por usuários, rodariam no endereço do site. */
const SCRIPTABLE_EXTENSIONS = new Set(['.html', '.htm', '.xhtml', '.xht', '.shtml', '.xml', '.xsl', '.mht', '.mhtml'])

/** Extensions that carry a content hash in their filename (immutable) */
const HASHED_EXT = /\.[0-9a-f]{8,}\.\w+$/

/**
 * Generate a weak ETag from Bun.file() metadata.
 * Uses file.lastModified (ms timestamp) which is available without reading the file.
 * Size comes from stat() since BunFile.size is unreliable until contents are read.
 */
function generateETag(size: number, lastModified: number): string {
  return `W/"${size.toString(16)}-${lastModified.toString(16)}"`
}

/** Sanitize a filename for use in Content-Disposition header */
function sanitizeFilename(name: string): string {
  // Remover caracteres de controle é o objetivo desta regex.
  // biome-ignore lint/suspicious/noControlCharactersInRegex: recusa bytes de controle no caminho
  return name.replace(/[/\\:\0\x01-\x1f\x7f]/g, '_').replace(/"/g, '\\"')
}

/** O header só aceita ASCII: o nome de verdade vai em `filename*`, e `filename` fica para clientes antigos. */
function attachment(name: string): string {
  const safe = sanitizeFilename(name)
  const encoded = encodeURIComponent(name).replace(
    /['()*]/g,
    (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`,
  )
  return `attachment; filename="${safe.replace(/[^\x20-\x7e]/g, '_')}"; filename*=UTF-8''${encoded}`
}

/** Check if a MIME type or extension should force download */
function shouldForceDownload(filePath: string, mimeType: string | undefined, isUpload: boolean): boolean {
  const ext = extname(filePath).toLowerCase()
  if (isUpload && SCRIPTABLE_EXTENSIONS.has(ext)) return true
  if (DANGEROUS_EXTENSIONS.has(ext)) return true
  if (mimeType && DANGEROUS_MIME_TYPES.has(mimeType)) return true
  return false
}

/** `.env`, `.git/`... nunca são públicos; `.well-known` é, por definição. */
const isHidden = (path: string): boolean =>
  path.split(sep).some((name) => name.startsWith('.') && name !== '.well-known')

export const staticFilesPlugin: Plugin = {
  name: 'static-files',
  description: 'Serve os arquivos públicos e os enviados',
  author: 'FluxStack Team',
  priority: 'normal',
  category: 'core',
  tags: ['static', 'files', 'uploads'],

  setup: async (context: PluginContext) => {
    if (!pluginsConfig.staticFilesEnabled) {
      context.logger.debug('Plugin de arquivos estáticos desligado')
      return
    }

    const projectRoot = process.cwd()
    const publicDir = resolve(projectRoot, pluginsConfig.staticPublicDir)
    const uploadsDir = resolve(projectRoot, pluginsConfig.staticUploadsDir)
    const cacheMaxAge = pluginsConfig.staticCacheMaxAge
    const enablePublic = pluginsConfig.staticEnablePublic
    const enableUploads = pluginsConfig.staticEnableUploads

    // Async handler — uses Bun.file() APIs instead of Node fs
    const serveFile =
      (baseDir: string, isUpload: boolean) =>
      async ({ params, set, request }: Context) => {
        const requestedPath = decodePath(params['*'] || '')
        if (requestedPath === null) {
          set.status = 400
          return { error: 'Caminho inválido' }
        }

        // `join`: um caminho que começa com `/` continua dentro da pasta. É o mesmo que o `proxy` vê (core/server/proxy.ts).
        const filePath = resolve(join(baseDir, requestedPath))

        // Path traversal protection
        if (!filePath.startsWith(baseDir + sep)) {
          set.status = 400
          return { error: 'Caminho inválido' }
        }

        const file = Bun.file(filePath)

        // Bun.file().stat() — single async call, no Node fs import needed.
        // Returns size, isFile(), ctime etc. without reading file contents.
        let stat: Awaited<ReturnType<typeof file.stat>>
        try {
          if (isHidden(filePath.slice(baseDir.length + 1))) throw new Error('hidden')
          if (!(await isExactPath(baseDir, filePath))) throw new Error('outra escrita do nome')
          stat = await file.stat()
          if (!stat.isFile()) {
            set.status = 404
            return { error: 'Não é um arquivo' }
          }
        } catch {
          set.status = 404
          return { error: 'Arquivo não encontrado' }
        }

        // ETag from stat.size (reliable) + file.lastModified (Bun-native, no extra syscall)
        const etag = generateETag(stat.size, file.lastModified)
        const lastModified = new Date(file.lastModified).toUTCString()

        // Conditional request: If-None-Match takes priority over If-Modified-Since
        const ifNoneMatch = request?.headers?.get?.('if-none-match')
        if (ifNoneMatch && ifNoneMatch === etag) {
          set.status = 304
          return null
        }

        const ifModifiedSince = request?.headers?.get?.('if-modified-since')
        if (!ifNoneMatch && ifModifiedSince) {
          const clientDate = new Date(ifModifiedSince).getTime()
          // O header não tem milissegundos; o arquivo tem.
          if (Math.floor(file.lastModified / 1000) * 1000 <= clientDate) {
            set.status = 304
            return null
          }
        }

        // Security headers
        set.headers['x-content-type-options'] = 'nosniff'
        set.headers['etag'] = etag
        set.headers['last-modified'] = lastModified

        // Cache strategy: hashed assets are immutable, uploads get short cache
        if (!isUpload && HASHED_EXT.test(requestedPath)) {
          set.headers['cache-control'] = `public, max-age=${cacheMaxAge}, immutable`
        } else if (isUpload) {
          set.headers['cache-control'] = 'public, max-age=3600, must-revalidate'
        } else {
          set.headers['cache-control'] = `public, max-age=${cacheMaxAge}`
        }

        // Force download for dangerous MIME types
        // file.type is resolved from extension by Bun — no disk I/O
        if (shouldForceDownload(filePath, file.type, isUpload)) {
          set.headers['content-disposition'] = attachment(basename(requestedPath) || 'download')
        }

        // Returning Bun.file() directly lets Bun use sendfile(2) for zero-copy transfer
        return file
      }

    // Container sem permissão de escrita não impede o servidor de subir: sem a pasta, a rota dá 404.
    const ensureDir = (path: string) =>
      mkdir(path, { recursive: true }).catch((error: NodeJS.ErrnoException) =>
        context.logger.warn(`Arquivos estáticos: não foi possível criar ${path} (${error.code})`),
      )

    // Register routes based on config flags
    const app = context.app as import('elysia').Elysia
    if (enablePublic) {
      await ensureDir(publicDir)
      app.get('/api/static/*', serveFile(publicDir, false))
      context.logger.debug('Rota dos arquivos públicos registrada: /api/static/*')
    }

    if (enableUploads) {
      await ensureDir(uploadsDir)
      app.get('/api/uploads/*', serveFile(uploadsDir, true))
      context.logger.debug('Rota dos arquivos enviados registrada: /api/uploads/*')
    }

    const routes = [...(enablePublic ? ['/api/static/*'] : []), ...(enableUploads ? ['/api/uploads/*'] : [])]

    if (routes.length > 0) {
      context.logger.debug('Plugin de arquivos estáticos pronto', { routes })
    }
  },
}
