import { join } from 'path'
import { generateLiveComponentsFile } from '@fluxstack/live/build'
import { writeLiveRoomsFile } from './live-rooms-file'

/**
 * Escreve as listas de Live Components e de salas de app/server/live que o servidor importa. Devolve quantos
 * componentes achou, ou -1 se a pasta não existe. Lista igual não é regravada: reiniciaria o dev à toa.
 */
export function writeLiveFiles(root = process.cwd()): number {
  const componentsDir = join(root, 'app', 'server', 'live')
  const outDir = join(root, 'core', 'server', 'live')
  writeLiveRoomsFile({
    roomsDir: join(componentsDir, 'rooms'),
    outFile: join(outDir, 'auto-generated-rooms.ts'),
    importPrefix: '@app/server/live/rooms',
  })
  return generateLiveComponentsFile({
    componentsDir,
    outFile: join(outDir, 'auto-generated-components.ts'),
    importPrefix: '@app/server/live',
  })
}
