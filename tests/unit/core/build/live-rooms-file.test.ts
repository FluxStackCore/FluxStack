import { mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { LiveRoom } from '@fluxstack/live'
import { writeLiveRoomsFile } from '@core/build/live-rooms-file'
import { findRoomClasses } from '@core/server/live/room-classes'

let dir: string
let outFile: string
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'fluxstack-rooms-'))
  mkdirSync(join(dir, 'rooms'))
  outFile = join(dir, 'gerado.ts')
})
afterEach(() => rmSync(dir, { recursive: true, force: true }))

const write = () =>
  writeLiveRoomsFile({ roomsDir: join(dir, 'rooms'), outFile, importPrefix: '@app/server/live/rooms' })

it('basta criar o arquivo da sala: ele entra na lista', () => {
  for (const name of ['Vendas.ts', 'Chat.ts', 'Chat.test.ts', 'tipos.d.ts', 'notas.md'])
    writeFileSync(join(dir, 'rooms', name), '')
  expect(write()).toBe(2)
  const text = readFileSync(outFile, 'utf8')
  expect(text).toContain("from '@app/server/live/rooms/Chat'")
  expect(text).toContain("from '@app/server/live/rooms/Vendas'")
  expect(text).not.toMatch(/test|tipos|notas/)
})

it('sem mudança não regrava, para o dev não reiniciar sem parar', () => {
  writeFileSync(join(dir, 'rooms', 'Chat.ts'), '')
  write()
  const before = statSync(outFile).mtimeMs
  write()
  expect(statSync(outFile).mtimeMs).toBe(before)
})

it('projeto sem a pasta rooms/ continua ligando', () => {
  rmSync(join(dir, 'rooms'), { recursive: true })
  expect(write()).toBe(0)
  expect(readFileSync(outFile, 'utf8')).toContain('export const liveRoomModules')
})

it('acha as salas do arquivo, e aceita a lista antiga escrita à mão sem repetir', () => {
  class Chat extends LiveRoom {
    static roomName = 'chat'
  }
  class Vendas extends LiveRoom {
    static roomName = 'vendas'
  }
  expect(findRoomClasses([{ Chat, LIMITE: 10, util: () => 1 }, { liveRoomClasses: [Chat, Vendas] }])).toEqual([
    Chat,
    Vendas,
  ])
})
