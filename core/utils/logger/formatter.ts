/**
 * FluxStack Logger - Message Formatter
 * Formats log messages with proper object inspection
 */

import { inspect } from 'util'
import { LOGGER_CONFIG } from './config'

/**
 * Format a log message with proper object inspection
 */
export function formatMessage(message: unknown, args: unknown[] = []): string {
  const inspectOptions = {
    depth: LOGGER_CONFIG.objectDepth,
    colors: LOGGER_CONFIG.enableColors,
    compact: false,
    breakLength: 100,
  }

  // Format the main message
  let formattedMessage: string

  if (typeof message === 'string') {
    formattedMessage = message
  } else if (message instanceof Error) {
    // Special handling for Error objects
    formattedMessage = `${message.name}: ${message.message}\n${message.stack || ''}`
  } else if (typeof message === 'object' && message !== null) {
    // Use util.inspect for better object formatting
    formattedMessage = inspect(message, inspectOptions)
  } else {
    formattedMessage = String(message)
  }

  // Format additional arguments (skip undefined values)
  if (args.length > 0) {
    const formattedArgs = args
      .filter((arg) => arg !== undefined) // Skip undefined values
      .map((arg) => {
        if (typeof arg === 'object' && arg !== null) {
          return inspect(arg, inspectOptions)
        }
        return String(arg)
      })
      .join(' ')

    // Only add formatted args if there are any after filtering
    if (formattedArgs.length > 0) {
      return `${formattedMessage} ${formattedArgs}`
    }
  }

  return formattedMessage
}

// Controles que não são quebra de linha, tabulação nem a cor (ESC[31m) que o próprio logger usa
// biome-ignore lint/suspicious/noControlCharactersInRegex: mostrar os caracteres de controle é a função disto
const CONTROLS = /\u001b(?!\[[\d;]*m)|[\u0000-\u0008\u000b\u000c\u000e-\u001a\u001c-\u001f\u007f-\u009f]/g

/**
 * Só o começo do registro fica na margem. A mensagem pode ter texto escrito no navegador, e uma quebra de linha nele
 * pareceria outro registro no log.
 */
export const indentRecord = (text: string): string =>
  text
    .trimEnd()
    .replace(CONTROLS, (char) => `\\x${char.charCodeAt(0).toString(16).padStart(2, '0')}`)
    .replace(/\r\n?|[\n\u2028\u2029]/g, '\n    ')

/**
 * Format a section title
 */
export function formatSection(title: string): string {
  return `=== ${title.toUpperCase()} ===`
}

/**
 * Format an important message
 */
export function formatImportant(title: string): string {
  return `■ ${title.toUpperCase()} ■`
}

/**
 * Format operation start
 */
export function formatOperationStart(operation: string): string {
  return `▶ INICIANDO: ${operation}`
}

/**
 * Format operation success
 */
export function formatOperationSuccess(operation: string): string {
  return `✓ CONCLUÍDO: ${operation}`
}
