/**
 * Entrada do `bun run dev`: liga a tela de erro e o terminal, e só então o servidor do app. Se ele não consegue nem
 * ligar (import errado, erro de sintaxe), o motivo aparece no navegador até o arquivo ser corrigido.
 */
import { devTools } from '../utils/dev-tools'
import { serverLog } from '../utils/server-log'
import { createDevTools } from './tools'
import { serveBootError } from './boot-error'
import { watchRestart } from './restart'
import { watchLiveFiles } from './watch-live'
import { watchMigrations } from './watch-migrations'

const tools = createDevTools()
devTools.current = tools
watchLiveFiles()
watchMigrations({ restart: await watchRestart(), warn: (message) => serverLog.warn(message) })

try {
  await import('../../app/server/index')
} catch (error) {
  await serveBootError(error)
}
