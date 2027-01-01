/**
 * FluxStack Logger - Stack Trace Analysis
 * Extracts caller information from stack traces
 */

import { existsSync } from 'fs'
import { join, relative, sep } from 'path'

export interface CallerInfo {
  file: string
  line: number
  function: string
}

/**
 * A pasta do framework quando ele roda dos próprios arquivos: `core/` no projeto, ou `node_modules/fluxstack`. Lá
 * dentro, um arquivo dele conta como quem chamou, e o de outra biblioteca continua de fora. No build tudo é um
 * arquivo só, e este não está ao lado.
 */
const FRAMEWORK = existsSync(join(import.meta.dirname, 'stack-trace.ts'))
  ? join(import.meta.dirname, '..', '..') + sep
  : null

// Cache for caller information
const callerCache = new Map<string, CallerInfo>()
const MAX_CACHE_SIZE = 1000

/**
 * Get information about the caller (file, line, function)
 */
export function getCallerInfo(): CallerInfo {
  const originalFunc = Error.prepareStackTrace
  let callerInfo: CallerInfo = { file: 'unknown', line: 0, function: 'unknown' }

  try {
    const err = new Error()
    let stack: NodeJS.CallSite[] = []

    // `err.stack` é string no tipo; capturamos os CallSites pelo próprio hook (chamado ao ler `stack`).
    Error.prepareStackTrace = (_: Error, stackTraces: NodeJS.CallSite[]) => {
      stack = stackTraces
      return ''
    }
    void err.stack

    // Find the first frame that is not from the logger
    for (let i = 2; i < stack.length; i++) {
      const callSite = stack[i]
      if (callSite === undefined) continue
      const fileName = callSite.getFileName()

      if (
        fileName &&
        !fileName.includes('logger') &&
        (!fileName.includes('node_modules') || (FRAMEWORK !== null && fileName.startsWith(FRAMEWORK))) &&
        !fileName.includes('bun:') &&
        !fileName.includes('<anonymous>')
      ) {
        const relativeFile = relative(process.cwd(), fileName)
        const lineNumber = callSite.getLineNumber() || 0
        const cacheKey = `${relativeFile}:${lineNumber}`

        // Check cache
        if (callerCache.has(cacheKey)) {
          return callerCache.get(cacheKey)!
        }

        callerInfo = {
          file: relativeFile,
          line: lineNumber,
          function: callSite.getFunctionName() || 'anonymous',
        }

        // Cache the result
        if (callerCache.size >= MAX_CACHE_SIZE) {
          // Remove oldest entry
          const firstKey = callerCache.keys().next().value
          if (firstKey !== undefined) {
            callerCache.delete(firstKey)
          }
        }

        callerCache.set(cacheKey, callerInfo)
        break
      }
    }
  } catch {
    // Silently fail - return default caller info
  } finally {
    Error.prepareStackTrace = originalFunc
  }
  return callerInfo
}

/**
 * Clear caller cache (useful for testing)
 */
export function clearCallerCache(): void {
  callerCache.clear()
}

/**
 * Format caller info for display
 */
export function formatCallerInfo(info: CallerInfo, colorFn: (str: string) => string): string {
  const fileInfo = colorFn(`[${info.file}:${info.line}]`)
  const functionInfo = info.function !== 'unknown' ? colorFn(`[${info.function}]`) : ''
  return functionInfo ? `${fileInfo} ${functionInfo}` : fileInfo
}
