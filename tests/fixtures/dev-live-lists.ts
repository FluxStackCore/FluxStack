// Roda com `bun --watch`, na pasta de um projeto de teste (ver tests/integration/live/dev-lists.test.ts): o começo do
// `bun run dev`, só com o que cuida das listas de Live Components e de salas.
import { writeLiveFiles } from '@core/build/live-files'
import { watchLiveFiles } from '@core/dev/watch-live'
import { loadLiveLists } from '@core/server/live/registry'

watchLiveFiles()
writeLiveFiles()
const { components, rooms } = await loadLiveLists()
const names = [
  // `versao` mostra que o arquivo editado foi lido de novo.
  ...components.map((component) => component.name + ('versao' in component ? `@${component.versao}` : '')),
  ...rooms.flatMap((room) => Object.keys(room)),
]
console.log(`LIGOU [${names.sort().join(',')}]`)
setInterval(() => {}, 60_000)
