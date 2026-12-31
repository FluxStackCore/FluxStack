/**
 * Standalone Frontend Development
 * Starts Vite dev server directly without Elysia backend
 */

import { clientConfig } from '../config/system/index'
import type { LogLevel } from 'vite'
import { buildLogger } from '../utils/build-logger'

type ViteDevServer = Awaited<ReturnType<typeof import('vite')['createServer']>>

let viteServer: ViteDevServer | null = null

export const startFrontendOnly = async (config: Record<string, unknown> = {}) => {
  const port = (config.vitePort ?? clientConfig.vite.port ?? 5173) as number
  const host = (config.viteHost ?? clientConfig.vite.host ?? 'localhost') as string
  const logLevel = (config.logLevel || clientConfig.vite.logLevel || 'info') as LogLevel

  buildLogger.info(`⚛️  FluxStack: só o frontend`)
  buildLogger.info(`🌐 http://${host}:${port}`)
  buildLogger.info('')

  try {
    // Dynamic import of vite
    const { createServer } = await import('vite')

    // Start Vite dev server programmatically
    viteServer = await createServer({
      configFile: './vite.config.ts',
      server: {
        port,
        host,
        ...(clientConfig.vite.strictPort !== undefined ? { strictPort: clientConfig.vite.strictPort } : {}),
      },
      logLevel,
    })

    await viteServer.listen()

    buildLogger.success(`✅ Frontend no ar!`)
    buildLogger.info('')

    // Setup cleanup on process exit
    const cleanup = async () => {
      if (viteServer) {
        buildLogger.info('\n🛑 Parando o frontend...')
        await viteServer.close()
        viteServer = null
        process.exit(0)
      }
    }

    process.on('SIGINT', cleanup)
    process.on('SIGTERM', cleanup)
    process.on('exit', cleanup)

    return viteServer
  } catch (error) {
    // Check if error is related to port already in use
    const errorMessage = error instanceof Error ? error.message : String(error)
    const isPortInUse =
      errorMessage.includes('EADDRINUSE') ||
      errorMessage.includes('address already in use') ||
      (errorMessage.includes('Port') && errorMessage.includes('is in use'))

    if (isPortInUse) {
      buildLogger.error(`❌ O Vite não ligou: a porta ${port} já está em uso`)
      buildLogger.info(`💡 O que fazer:`)
      buildLogger.info(`   1. Pare o programa que usa a porta ${port}`)
      buildLogger.info(`   2. Ou mude VITE_PORT no .env`)
      buildLogger.info(
        `   3. Para achar o programa: ${process.platform === 'win32' ? `netstat -ano | findstr :${port}` : `lsof -ti:${port} | xargs kill -9`}`,
      )
      process.exit(1)
    } else {
      buildLogger.error('❌ O Vite não ligou:', errorMessage)
      buildLogger.error('Erro completo:', error)
      process.exit(1)
    }
  }
}
