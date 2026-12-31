/**
 * Entrada do `bun run dev`: liga a tela de erro e o terminal, e só então o servidor do app. Se ele não consegue nem
 * ligar (import errado, erro de sintaxe), o motivo aparece no navegador até o arquivo ser corrigido.
 */
import { devTools } from '@core/utils/dev-tools'
import { createDevTools } from './tools'
import { serveBootError } from './boot-error'

const tools = createDevTools()
devTools.current = tools

try {
  await import('../../app/server/index')
} catch (error) {
  await serveBootError(error)
}
