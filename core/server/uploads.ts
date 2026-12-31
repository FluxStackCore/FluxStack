/**
 * Grava um arquivo recebido num formulário na pasta de envios e devolve o endereço dele.
 *
 *   const photo = await saveUpload(input.data.photo, { folder: 'fotos' })   // '/api/uploads/fotos/3f9c…e1.png'
 *
 * Só grava: tipo e tamanho são conferidos antes, no schema (`t.File`). O nome é sorteado; o que veio do navegador
 * nunca é usado. Guia: https://github.com/FluxStackCore/FluxStack/blob/main/LLMD/resources/server-actions.md
 */
import { mkdir } from 'node:fs/promises'
import { join, resolve } from 'node:path'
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

export async function saveUpload(file: File, { folder = '' }: SaveUploadOptions = {}): Promise<string> {
  if (folder !== '' && !/^[\w-]+(\/[\w-]+)*$/.test(folder)) {
    throw new Error(
      `saveUpload: pasta inválida (${JSON.stringify(folder)}). Use letras, números, - e _, separados por /.`,
    )
  }
  const type = file.type.split(';')[0]?.trim().toLowerCase() ?? ''
  const name = `${crypto.randomUUID().replaceAll('-', '')}${EXTENSIONS[type] ?? ''}`
  // A mesma pasta que /api/uploads/* serve (STATIC_UPLOADS_DIR).
  const dir = join(resolve(pluginsConfig.staticUploadsDir), folder)
  await mkdir(dir, { recursive: true })
  await Bun.write(join(dir, name), file)
  return `/api/uploads/${folder === '' ? '' : `${folder}/`}${name}`
}
