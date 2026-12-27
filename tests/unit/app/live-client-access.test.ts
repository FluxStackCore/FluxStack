import { readdirSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { liveRoomClasses } from '@app/server/live/rooms'
import { LiveForm } from '@app/server/live/LiveForm'

// Os exemplos são copiados para cada projeto novo: todos dizem o que o navegador pode mexer.
describe('acesso do navegador nos exemplos de Live', () => {
  it.each(liveRoomClasses.map((room) => [room.roomName, room] as const))(
    'sala %s: um membro não forja eventos do servidor',
    (_name, room) => {
      expect(room.$options?.clientEvents).toEqual([])
    },
  )

  const folder = join(process.cwd(), 'app/server/live')
  const names = readdirSync(folder).flatMap((file) => file.match(/^(Live\w+)\.ts$/)?.[1] ?? [])

  it.each(names)('%s declara os campos que o navegador grava', async (name) => {
    const module: Record<string, { updatableFields?: readonly string[] }> = await import(join(folder, `${name}.ts`))
    expect(module[name]?.updatableFields).toBeDefined()
  })

  it('LiveForm só deixa gravar o que a pessoa digita', () => {
    expect(LiveForm.updatableFields).toEqual(['name', 'email', 'message'])
  })
})
