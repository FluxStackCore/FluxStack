import { existsSync, watch } from 'fs'
import { join } from 'path'
import { writeLiveFiles } from '@core/build/live-files'

/**
 * Componente ou sala em arquivo novo aparece sem reiniciar à mão: ninguém importa o arquivo ainda, então o
 * `bun --watch` não o vê. Regravar as listas, que ele vê, religa o servidor.
 */
export function watchLiveFiles(root = process.cwd()): void {
  const folder = join(root, 'app', 'server', 'live')
  if (!existsSync(folder)) return
  let timer: ReturnType<typeof setTimeout> | undefined
  watch(folder, { recursive: true }, () => {
    clearTimeout(timer)
    // O editor grava em mais de um passo.
    timer = setTimeout(() => writeLiveFiles(root), 100)
  })
}
