import { existsSync, mkdirSync, readdirSync, readFileSync, rmdirSync, rmSync, writeFileSync } from 'fs'
import { dirname, isAbsolute, join, relative, resolve } from 'path'
import { generateLiveComponentsFile } from '@fluxstack/live/build'
import { LIVE_LISTS } from '../server/live/registry'
import { generatedDir } from '../utils/generated-dir'
import { writeLiveRoomsFile } from './live-rooms-file'

/** Como um arquivo da pasta `from` importa `to`: pelo caminho, sem depender dos apelidos do tsconfig.json do projeto. */
function importPath(from: string, to: string): string {
  const path = relative(from, to).replaceAll('\\', '/')
  // Noutro disco do Windows não há caminho relativo.
  return isAbsolute(path) || path.startsWith('.') ? path : `./${path}`
}

/** Até a 1.26 as listas ficavam em core/, fora do Git: num projeto atualizado, continuariam lá, importando o que já saiu. */
function removeOldLists(root: string): void {
  const dir = join(root, 'core', 'server', 'live')
  const lists = ['components', 'rooms'].map((list) => join(dir, `auto-generated-${list}.ts`)).filter(existsSync)
  for (const list of lists) rmSync(list)
  // Quem recebeu a atualização pelo Git ficaria com a pasta core/ vazia.
  for (let at = dir; lists.length > 0 && at !== root && readdirSync(at).length === 0; at = dirname(at)) rmdirSync(at)
}

/**
 * Escreve em `.fluxstack/` as listas de Live Components e de salas de app/server/live, que o servidor lê ao ligar
 * (core/server/live/registry.ts). Devolve quantos componentes achou, ou -1 se a pasta não existe. Lista igual não é
 * regravada: reiniciaria o dev à toa.
 *
 * @param outDir outra pasta para as listas: a de onde o servidor roda, quando não é a raiz do projeto
 */
export function writeLiveFiles(root = process.cwd(), outDir = generatedDir(root)): number {
  const componentsDir = join(root, 'app', 'server', 'live')
  const roomsDir = join(componentsDir, 'rooms')
  removeOldLists(root)
  mkdirSync(outDir, { recursive: true })
  writeLiveRoomsFile({ roomsDir, outFile: join(outDir, LIVE_LISTS.rooms), importPrefix: importPath(outDir, roomsDir) })
  const outFile = join(outDir, LIVE_LISTS.components)
  // Sem `importPrefix`, o caminho também é relativo.
  const generate = () => generateLiveComponentsFile({ componentsDir, outFile })
  const count = generate()
  if (existsSync(outFile)) return count
  // Sem app/server/live ela não escreve nada, e a entrada do build importa a lista assim mesmo. Com um arquivo no
  // lugar, escreve a lista vazia.
  writeFileSync(outFile, '')
  return generate()
}

function writeIfChanged(file: string, text: string): void {
  if (!existsSync(file) || readFileSync(file, 'utf-8') !== text) writeFileSync(file, text)
}

/**
 * Escreve a entrada do build do servidor e devolve o caminho dela. No pacote pronto não há app/server/live para ler:
 * `.fluxstack/live.ts` entrega as listas ao framework, e só então o servidor do app é carregado. São dois arquivos
 * porque os imports de um arquivo rodam antes das linhas dele, e o servidor do app liga ao ser importado.
 */
export function writeServerEntry(appEntry: string, root = process.cwd()): string {
  const dir = generatedDir(root)
  const from = (file: string) => importPath(dir, file).replace(/\.tsx?$/, '')
  const list = (name: keyof typeof LIVE_LISTS) => `./${LIVE_LISTS[name].replace(/\.ts$/, '')}`
  writeIfChanged(
    join(dir, 'live.ts'),
    `// Gerado pelo build. Não edite.
import { setLiveLists } from '${from(join(import.meta.dirname, '..', 'server', 'live', 'registry.ts'))}'

setLiveLists(async () => ({
  components: (await import('${list('components')}')).liveComponentClasses,
  rooms: (await import('${list('rooms')}')).liveRoomModules,
}))
`,
  )
  const entry = join(dir, 'index.ts')
  writeIfChanged(
    entry,
    `// Gerado pelo build: a entrada do pacote do servidor. Não edite.
import './live'
import '${from(resolve(root, appEntry))}'
`,
  )
  return entry
}
