/**
 * Grava um arquivo recebido num formulário na pasta de envios e devolve o endereço dele.
 *
 *   const photo = await saveUpload(input.data.photo, { folder: 'fotos' })   // '/api/uploads/fotos/3f9c…e1.png'
 *
 * Só grava: tipo e tamanho são conferidos antes, no schema (`t.File`). O nome é sorteado; o que veio do navegador
 * nunca é usado. Guia: https://github.com/FluxStackCore/FluxStack/blob/main/LLMD/resources/server-actions.md
 */
import { mkdir } from 'node:fs/promises'
import { isAbsolute, join, relative, resolve } from 'node:path'
import { file as elysiaFile } from 'elysia'
import { pluginsConfig } from '../config/system/index'

/** Lista fechada: a extensão nunca é montada com o texto do tipo, que vem do navegador. Fora dela, grava sem extensão. */
const EXTENSIONS: Record<string, string> = {
  'image/png': '.png',
  'image/jpeg': '.jpg',
  'image/webp': '.webp',
  'image/gif': '.gif',
  'image/avif': '.avif',
  'application/pdf': '.pdf',
  'text/plain': '.txt',
  'text/csv': '.csv',
  'application/json': '.json',
  'application/zip': '.zip',
  'audio/mpeg': '.mp3',
  'audio/ogg': '.ogg',
  'audio/wav': '.wav',
  'video/mp4': '.mp4',
  'video/webm': '.webm',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': '.docx',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': '.xlsx',
}

export interface SaveUploadOptions {
  /** Subpasta dentro da pasta de envios: `'fotos'` ou `'fotos/perfil'`. Escreva no código; nunca venha do formulário. */
  folder?: string
}

/**
 * Anexo que nem todos podem ver. Fica fora da pasta pública, e só sai por uma rota sua, que confere quem pede:
 *
 *   const key = await savePrivateUpload(input.data.contrato, { folder: 'contratos' })   // guarde no banco
 *   .get('/contratos/:id', ({ params, user, status }) => podeVer(user, params.id) ? privateUpload(key) : status(403, ...))
 */
export async function savePrivateUpload(file: File, options?: SaveUploadOptions): Promise<string> {
  const { privateUploadsDir, staticUploadsDir } = pluginsConfig
  const inside = relative(resolve(staticUploadsDir), resolve(privateUploadsDir))
  if (!inside.startsWith('..') && !isAbsolute(inside)) {
    throw new Error(
      `savePrivateUpload: PRIVATE_UPLOADS_DIR (${privateUploadsDir}) fica dentro de STATIC_UPLOADS_DIR (${staticUploadsDir}), que é pública. Use outra pasta.`,
    )
  }
  return store(file, privateUploadsDir, options)
}

/** O arquivo de uma chave de `savePrivateUpload`, para devolver numa rota. `null`: não existe. */
export async function privateUpload(key: string): Promise<ReturnType<typeof elysiaFile> | null> {
  // A chave vem do banco, mas um endereço montado com ela não pode sair da pasta.
  if (!/^([\w-]+\/)*[0-9a-f]{32}(\.[a-z0-9]+)?$/.test(key)) return null
  const path = join(resolve(pluginsConfig.privateUploadsDir), key)
  return (await Bun.file(path).exists()) ? elysiaFile(path) : null
}

export async function saveUpload(file: File, options?: SaveUploadOptions): Promise<string> {
  // A mesma pasta que /api/uploads/* serve (STATIC_UPLOADS_DIR).
  return `/api/uploads/${await store(file, pluginsConfig.staticUploadsDir, options)}`
}

/** Devolve o caminho dentro de `root`, com `/`. */
async function store(file: File, root: string, { folder = '' }: SaveUploadOptions = {}): Promise<string> {
  if (folder !== '' && !/^[\w-]+(\/[\w-]+)*$/.test(folder)) {
    throw new Error(
      `saveUpload: pasta inválida (${JSON.stringify(folder)}). Use letras, números, - e _, separados por /.`,
    )
  }
  const type = file.type.split(';')[0]?.trim().toLowerCase() ?? ''
  const name = `${crypto.randomUUID().replaceAll('-', '')}${EXTENSIONS[type] ?? ''}`
  const dir = join(resolve(root), folder)
  await mkdir(dir, { recursive: true })
  await Bun.write(join(dir, name), file)
  return `${folder === '' ? '' : `${folder}/`}${name}`
}
