/**
 * De onde o servidor tira os Live Components e as salas do projeto. O dev e o build escrevem duas listas em
 * `.fluxstack/`, na raiz do projeto (core/build/live-files.ts), e o framework as recebe sem importar nada pelo lugar
 * em que ele próprio está:
 *   - dev e testes: lê os dois arquivos do disco;
 *   - build: o pacote do servidor entra por `.fluxstack/index.ts`, que as entrega aqui antes de carregar o app.
 */
import type { LiveServerOptions } from '@fluxstack/live'
import { existsSync } from 'fs'
import { join } from 'path'
import { pathToFileURL } from 'url'
import { GENERATED_DIR } from '../../utils/generated-dir'
import { processSingleton } from '../../utils/process-singleton'

export interface LiveLists {
  components: NonNullable<LiveServerOptions['components']>
  /** O que cada arquivo de `rooms/` exporta: as classes de sala saem daí (./room-classes.ts). */
  rooms: object[]
}

/** Os arquivos das listas, dentro de `.fluxstack/`. */
export const LIVE_LISTS = { components: 'live-components.ts', rooms: 'live-rooms.ts' } as const

// No processo, e não no módulo: quem entrega e quem lê podem ser cópias diferentes deste arquivo.
const delivered = processSingleton<{ load?: () => Promise<LiveLists> }>('live-lists', () => ({}))

/** Chamada pelo arquivo que o build gera: no pacote do servidor as listas vão junto, e nada é lido do disco. */
export function setLiveLists(load: () => Promise<LiveLists>): void {
  delivered.load = load
}

/**
 * Este código está dentro de um pacote montado, e não no próprio arquivo? Ali as listas do disco não servem: elas
 * importam o @fluxstack/live de node_modules, e o servidor usa a cópia que veio no pacote. Nenhum componente montaria.
 */
const isBundled = !new URL(import.meta.url).pathname.endsWith('/registry.ts')

async function fromDisk(root: string, file: string): Promise<Record<string, unknown>> {
  const path = join(root, GENERATED_DIR, file)
  if (!existsSync(path)) {
    throw new Error(
      `Falta ${GENERATED_DIR}/${file}, a lista que o dev e o build geram a partir de app/server/live. ` +
        'Em produção, rode o que o `bun run build` montou: `bun run start`.',
    )
  }
  return (await import(/* @vite-ignore */ pathToFileURL(path).href)) as Record<string, unknown>
}

const listOf = <T>(value: unknown): T[] => (Array.isArray(value) ? (value as T[]) : [])

/** As listas entregues pelo build ou, sem ele, as que estão em `.fluxstack/`. */
export async function loadLiveLists(root = process.cwd()): Promise<LiveLists> {
  if (delivered.load) return delivered.load()
  if (isBundled) {
    throw new Error(
      'Este servidor foi montado sem os Live Components e as salas do projeto. Monte com `bun run build`, ou use ' +
        `${GENERATED_DIR}/index.ts, que ele escreve, como entrada do seu \`bun build\`.`,
    )
  }
  const { liveComponentClasses } = await fromDisk(root, LIVE_LISTS.components)
  const { liveRoomModules } = await fromDisk(root, LIVE_LISTS.rooms)
  return { components: listOf(liveComponentClasses), rooms: listOf(liveRoomModules) }
}
