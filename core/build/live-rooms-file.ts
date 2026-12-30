import { existsSync, readdirSync, readFileSync, writeFileSync } from 'fs'

export interface LiveRoomsFileOptions {
  roomsDir: string
  outFile: string
  /** Como o arquivo gerado importa a pasta das salas. */
  importPrefix: string
}

/**
 * Escreve um arquivo que importa tudo de `rooms/`: basta criar a sala. No build a pasta não existe
 * mais, e carregá-la do disco traria outra cópia do @fluxstack/live. Devolve quantos arquivos achou.
 */
export function writeLiveRoomsFile({ roomsDir, outFile, importPrefix }: LiveRoomsFileOptions): number {
  const names = (existsSync(roomsDir) ? readdirSync(roomsDir) : [])
    .filter((file) => file.endsWith('.ts') && !/\.(d|test|spec)\.ts$/.test(file))
    .map((file) => file.slice(0, -3))
    .sort()
  const text = [
    '// Gerado ao ligar o dev e no build, a partir de app/server/live/rooms. Não edite.',
    ...names.map((name, i) => `import * as room${i} from '${importPrefix}/${name}'`),
    '',
    `export const liveRoomModules: object[] = [${names.map((_, i) => `room${i}`).join(', ')}]`,
    '',
  ].join('\n')
  // Regravar igual reiniciaria o servidor de desenvolvimento.
  if (!existsSync(outFile) || readFileSync(outFile, 'utf-8') !== text) writeFileSync(outFile, text)
  return names.length
}
