// As listas de Live Components e de salas ficam em `.fluxstack/`, na raiz do projeto: o framework não escreve na
// própria pasta, que vai virar um pacote em node_modules (FluxStackCore/FluxStack#116).
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { writeLiveFiles, writeServerEntry } from '@core/build/live-files'
import { loadLiveLists } from '@core/server/live/registry'

let project: string
const path = (file: string) => join(project, file)
const read = (file: string) => readFileSync(path(file), 'utf8')

function write(files: Record<string, string>): void {
  for (const [file, text] of Object.entries(files)) {
    mkdirSync(join(path(file), '..'), { recursive: true })
    writeFileSync(path(file), text)
  }
}

/** Cada arquivo da pasta, com a hora da última gravação. */
const snapshot = (dir: string) =>
  readdirSync(path(dir), { recursive: true, encoding: 'utf8' })
    .map((name) => `${name.replaceAll('\\', '/')} ${statSync(join(path(dir), name)).mtimeMs}`)
    .sort()

// Sem importar pacote nenhum: o projeto de teste fica fora do repositório.
const COMPONENT = 'class LiveComponent {}\nexport class Contador extends LiveComponent {}\n'

beforeEach(() => {
  project = mkdtempSync(join(tmpdir(), 'fluxstack-listas-'))
  write({
    'app/server/live/Contador.ts': COMPONENT,
    'app/server/live/rooms/Sala.ts': 'export class Sala {}\n',
    'core/server/live/websocket-plugin.ts': '// o framework\n',
  })
})
afterEach(() => rmSync(project, { recursive: true, force: true }))

it('as listas vão para .fluxstack/, com caminho relativo, e nada é escrito em core/', () => {
  const core = snapshot('core')
  expect(writeLiveFiles(project)).toBe(1)
  expect(read('.fluxstack/live-components.ts')).toContain('import { Contador } from "../app/server/live/Contador"')
  expect(read('.fluxstack/live-rooms.ts')).toContain("import * as room0 from '../app/server/live/rooms/Sala'")
  // Fora do Git também num projeto cujo .gitignore não conhece a pasta
  expect(read('.fluxstack/.gitignore')).toBe('*\n')
  expect(snapshot('core')).toEqual(core)
})

it('sem mudança não regrava, para o dev não reiniciar sem parar', () => {
  writeLiveFiles(project)
  const before = snapshot('.fluxstack')
  writeLiveFiles(project)
  expect(snapshot('.fluxstack')).toEqual(before)
})

it('projeto sem app/server/live: as duas listas existem, vazias, e não são regravadas', async () => {
  rmSync(path('app'), { recursive: true })
  expect(writeLiveFiles(project)).toBe(-1)
  const before = snapshot('.fluxstack')
  expect(writeLiveFiles(project)).toBe(-1)
  expect(snapshot('.fluxstack')).toEqual(before)
  expect(await loadLiveLists(project)).toEqual({ components: [], rooms: [] })
})

it('as listas de antes da 1.27.0, que ficavam em core/, saem: importariam o componente que já foi apagado', () => {
  write({
    'core/server/live/auto-generated-components.ts': "import '@app/server/live/Apagado'\n",
    'core/server/live/auto-generated-rooms.ts': 'export const liveRoomModules = []\n',
  })
  writeLiveFiles(project)
  expect(readdirSync(path('core/server/live'))).toEqual(['websocket-plugin.ts'])
})

it('o servidor lê do disco as classes e os módulos das salas', async () => {
  writeLiveFiles(project)
  const { components, rooms } = await loadLiveLists(project)
  expect(components.map((component) => component.name)).toEqual(['Contador'])
  expect(rooms.map((room) => Object.keys(room))).toEqual([['Sala']])
})

it('sem as listas, o servidor diz o que falta em vez de ligar sem nenhum Live Component', async () => {
  await expect(loadLiveLists(project)).rejects.toThrow(/\.fluxstack\/live-components\.ts.*bun run build/s)
})

it('a entrada do build entrega as listas antes de carregar o servidor do app', () => {
  const entry = writeServerEntry('app/server/index.ts', project)
  expect(entry).toBe(path('.fluxstack/index.ts'))
  // A ordem dos imports é a ordem em que rodam: o servidor do app liga ao ser carregado.
  expect(read('.fluxstack/index.ts')).toMatch(/import '\.\/live'\nimport '\.\.\/app\/server\/index'\n$/)
  const registration = read('.fluxstack/live.ts')
  expect(registration).toMatch(/import \{ setLiveLists \} from '[^']*core\/server\/live\/registry'/)
  expect(registration).toContain("await import('./live-components')")
  expect(registration).toContain("await import('./live-rooms')")

  const before = snapshot('.fluxstack')
  writeServerEntry('app/server/index.ts', project)
  expect(snapshot('.fluxstack')).toEqual(before)
})
