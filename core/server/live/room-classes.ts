import { RoomRegistry, type LiveRoomClass } from '@fluxstack/live'

/**
 * As classes de sala exportadas pelos módulos de `app/server/live/rooms`. Uma lista escrita à mão
 * (`export const liveRoomClasses = [...]`) também vale, sem repetir as que já vieram dos arquivos.
 */
export function findRoomClasses(modules: object[]): LiveRoomClass[] {
  const exported: unknown[] = modules.flatMap((module) => Object.values(module).flat())
  return [...new Set(exported)].filter((value): value is LiveRoomClass => RoomRegistry.isLiveRoomClass(value))
}
