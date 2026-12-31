import { spawn } from 'bun'
import { existsSync, mkdirSync } from 'fs'
import { join } from 'path'
import type { BundleResult, BundleOptions } from '../types/build'
import { buildLogger } from '../utils/build-logger'
import { NOTICE } from './image-plugin'
import { writeProductionEntry } from './production-entry'
import { writeLiveFiles } from './live-files'

/** Ferramentas de build: fora do pacote do servidor e desnecessárias em produção. */
export const BUILD_ONLY_PACKAGES = [
  '@tailwindcss/vite',
  'tailwindcss',
  'lightningcss',
  'vite',
  '@vitejs/plugin-react',
  'rollup',
  'sharp',
]

export interface BundlerConfig {
  target: 'bun' | 'node' | 'docker'
  outDir: string
  sourceMaps: boolean
  minify?: boolean
  external?: string[]
}

export class Bundler {
  private config: BundlerConfig

  constructor(config: BundlerConfig) {
    this.config = config
  }

  async bundleClient(options: BundleOptions = {}): Promise<BundleResult> {
    buildLogger.section('Client Build', '⚡')
    buildLogger.step('Starting Vite build...')

    const startTime = Date.now()

    try {
      const buildProcess = spawn({
        cmd: ['bunx', 'vite', 'build', '--config', 'vite.config.ts'],
        cwd: process.cwd(),
        stdout: 'pipe',
        stderr: 'pipe',
        env: {
          ...process.env,
          NODE_ENV: 'production', // Force production environment for builds
          ...options.env,
        },
      })

      const exitCode = await buildProcess.exited
      const duration = Date.now() - startTime

      if (exitCode === 0) {
        buildLogger.success(`Client bundle completed in ${buildLogger.formatDuration(duration)}`)
        const output = await new Response(buildProcess.stdout).text()
        for (const line of new Set(output.split(/\r?\n/))) {
          if (line.startsWith(NOTICE)) buildLogger.warn(line.slice(NOTICE.length))
        }
        return {
          success: true,
          duration,
          outputPath: this.config.outDir,
          assets: await this.getClientAssets(),
        }
      } else {
        const stdout = await new Response(buildProcess.stdout).text()
        const stderr = await new Response(buildProcess.stderr).text()
        buildLogger.error('Client bundle failed')
        if (stdout.trim()) buildLogger.error(`stdout:\n${stdout.trim()}`)
        if (stderr.trim()) buildLogger.error(`stderr:\n${stderr.trim()}`)
        return {
          success: false,
          duration,
          error: stderr || stdout || 'Client build failed',
        }
      }
    } catch (error) {
      const duration = Date.now() - startTime
      return {
        success: false,
        duration,
        error: error instanceof Error ? error.message : 'Unknown error',
      }
    }
  }

  async bundleServer(entryPoint: string, options: BundleOptions = {}): Promise<BundleResult> {
    buildLogger.section('Server Build', '⚡')

    const startTime = Date.now()

    try {
      this.discoverLiveComponents()

      // Ensure output directory exists
      this.ensureOutputDirectory()

      // Get external dependencies
      const external = this.getExternalDependencies(options)

      const buildArgs = [
        'bun',
        'build',
        entryPoint,
        '--outdir',
        this.config.outDir,
        '--target',
        this.config.target,
        ...external.flatMap((ext) => ['--external', ext]),
      ]

      if (this.config.sourceMaps) {
        buildArgs.push('--sourcemap')
      }

      // Bun bundling only - no minification for better compatibility

      const buildProcess = spawn({
        cmd: buildArgs,
        stdout: 'pipe',
        stderr: 'pipe',
        env: {
          ...process.env,
          NODE_ENV: 'production', // Force production environment for builds
          ...options.env,
        },
      })

      const exitCode = await buildProcess.exited
      const duration = Date.now() - startTime

      if (exitCode === 0) {
        writeProductionEntry(this.config.outDir)
        buildLogger.success(`Server bundle completed in ${buildLogger.formatDuration(duration)}`)

        return {
          success: true,
          duration,
          outputPath: this.config.outDir,
          entryPoint: join(this.config.outDir, 'index.js'),
        }
      } else {
        const stdout = await new Response(buildProcess.stdout).text()
        const stderr = await new Response(buildProcess.stderr).text()

        buildLogger.error('Server bundle failed')
        if (stdout.trim()) buildLogger.error(`stdout:\n${stdout.trim()}`)
        if (stderr.trim()) buildLogger.error(`stderr:\n${stderr.trim()}`)

        return {
          success: false,
          duration,
          error: stderr || stdout || 'Server build failed',
        }
      }
    } catch (error) {
      const duration = Date.now() - startTime

      return {
        success: false,
        duration,
        error: error instanceof Error ? error.message : 'Unknown error',
      }
    }
  }

  /**
   * Get list of external dependencies that should not be bundled
   */
  private getExternalDependencies(options: BundleOptions = {}): string[] {
    return [...BUILD_ONLY_PACKAGES, ...(this.config.external || []), ...(options.external || [])]
  }

  /**
   * Ensure output directory exists
   */
  private ensureOutputDirectory(): void {
    if (!existsSync(this.config.outDir)) {
      mkdirSync(this.config.outDir, { recursive: true })
    }
  }

  private liveComponents: number | undefined

  /**
   * Refaz as listas de Live Components e de salas, uma vez por build. Antes da conferência de tipos: a lista antiga
   * ainda importaria um componente apagado.
   */
  writeLiveLists(): number {
    this.liveComponents ??= writeLiveFiles()
    return this.liveComponents
  }

  private discoverLiveComponents(): void {
    const count = this.writeLiveLists()
    if (count >= 0) {
      buildLogger.success(`Discovered ${count} Live Components`)
    } else {
      buildLogger.warn('No app/server/live/ directory found, skipping component discovery')
    }
  }

  private async getClientAssets(): Promise<string[]> {
    // This would analyze the build output to get asset information
    // For now, return empty array - can be enhanced later
    return []
  }

  async bundle(
    clientEntry?: string,
    serverEntry?: string,
    options: BundleOptions = {},
  ): Promise<{
    client: BundleResult
    server: BundleResult
  }> {
    const [clientResult, serverResult] = await Promise.all([
      clientEntry ? this.bundleClient(options) : Promise.resolve({ success: true, duration: 0 } as BundleResult),
      serverEntry
        ? this.bundleServer(serverEntry, options)
        : Promise.resolve({ success: true, duration: 0 } as BundleResult),
    ])

    return {
      client: clientResult,
      server: serverResult,
    }
  }
}
