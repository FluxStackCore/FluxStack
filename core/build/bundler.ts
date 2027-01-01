import { spawn } from 'bun'
import { existsSync, mkdirSync, rmSync } from 'fs'
import { join } from 'path'
import type { BundleResult, BundleOptions } from '../types/build'
import { buildLogger } from '../utils/build-logger'
import { NOTICE } from './image-plugin'
import { writeProductionEntry } from './production-entry'
import { writeLiveFiles, writeServerEntry } from './live-files'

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

/**
 * O `vite build`, rodado pelo Bun. Com `bunx vite`, quem roda é o Node, se houver um instalado, e ele recusa
 * TypeScript vindo de node_modules, onde o framework pode estar (ERR_UNSUPPORTED_NODE_MODULES_TYPE_STRIPPING).
 */
export const viteBuildCommand = (config = 'vite.config.ts'): string[] => [
  process.execPath,
  'x',
  '--bun',
  'vite',
  'build',
  '--config',
  config,
]

export interface BundlerConfig {
  target: 'bun' | 'node' | 'docker'
  outDir: string
  sourceMaps: boolean
  external?: string[]
}

export class Bundler {
  private config: BundlerConfig

  constructor(config: BundlerConfig) {
    this.config = config
  }

  async bundleClient(options: BundleOptions = {}): Promise<BundleResult> {
    buildLogger.section('Build do navegador', '⚡')
    buildLogger.step('Rodando o build do Vite...')

    const startTime = Date.now()

    try {
      const buildProcess = spawn({
        cmd: viteBuildCommand(),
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
        buildLogger.success(`Pacote do navegador pronto em ${buildLogger.formatDuration(duration)}`)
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
        buildLogger.error('O pacote do navegador falhou')
        if (stdout.trim()) buildLogger.error(`stdout:\n${stdout.trim()}`)
        if (stderr.trim()) buildLogger.error(`stderr:\n${stderr.trim()}`)
        return {
          success: false,
          duration,
          error: stderr || stdout || 'O build do navegador falhou',
        }
      }
    } catch (error) {
      const duration = Date.now() - startTime
      return {
        success: false,
        duration,
        error: error instanceof Error ? error.message : 'Erro desconhecido',
      }
    }
  }

  async bundleServer(entryPoint: string, options: BundleOptions = {}): Promise<BundleResult> {
    buildLogger.section('Build do servidor', '⚡')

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
        // As listas do Live não são importadas pelo framework: quem as entrega é a entrada gerada.
        writeServerEntry(entryPoint),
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
        buildLogger.success(`Pacote do servidor pronto em ${buildLogger.formatDuration(duration)}`)

        return {
          success: true,
          duration,
          outputPath: this.config.outDir,
          entryPoint: join(this.config.outDir, 'index.js'),
        }
      } else {
        const stdout = await new Response(buildProcess.stdout).text()
        const stderr = await new Response(buildProcess.stderr).text()

        buildLogger.error('O pacote do servidor falhou')
        if (stdout.trim()) buildLogger.error(`stdout:\n${stdout.trim()}`)
        if (stderr.trim()) buildLogger.error(`stderr:\n${stderr.trim()}`)

        return {
          success: false,
          duration,
          error: stderr || stdout || 'O build do servidor falhou',
        }
      }
    } catch (error) {
      const duration = Date.now() - startTime

      return {
        success: false,
        duration,
        error: error instanceof Error ? error.message : 'Erro desconhecido',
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
    // O @fluxstack/live escreve esta no dev, e ninguém a lê. Com um componente apagado depois, a conferência de tipos
    // acusava um arquivo que a pessoa não escreveu.
    rmSync(join('app', 'server', 'live', 'auto-generated-components.ts'), { force: true })
    return this.liveComponents
  }

  private discoverLiveComponents(): void {
    const count = this.writeLiveLists()
    if (count >= 0) {
      buildLogger.success(`${count} Live Components encontrados`)
    } else {
      buildLogger.warn('Não há a pasta app/server/live/: nenhum Live Component a registrar')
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
