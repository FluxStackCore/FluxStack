import {
  copyFileSync,
  cpSync,
  writeFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
} from 'fs'
import { join } from 'path'
import type { FluxStackConfig } from '../config'
import { pluginsConfig } from '@config'
import { RESULT_MARK } from './prerender'
import type { BuildResult, BundleResult } from '../types/build'
import { BUILD_ONLY_PACKAGES, Bundler } from './bundler'
import { startTypeCheck } from './type-check'
import { runtimeDependencies } from './runtime-dependencies'
import { cleanOutDir } from './clean'
import { assertOnePagePerAddress } from '../utils/page-files'
import { MIGRATIONS_DIR } from '../server/db/migrate'
import { Optimizer } from './optimizer'
import { buildLogger } from '../utils/build-logger'
import type { PluginRegistry } from '@fluxstack/plugin-kit'
import type { BuildContext, BuildAssetContext, BuildErrorContext } from '../plugins/types'

/**
 * Runtime shape of config properties - the FluxStackConfig type uses
 * complex conditional inference via defineConfig/defineNestedConfig
 * which causes spread results to collapse to {} at the type level.
 * We declare the actual runtime shapes explicitly.
 */
interface BuildConfigRuntime {
  target: string
  outDir: string
  sourceMaps: boolean
  clean: boolean
  mode: string
  external: string[]
  optimize: boolean
  typeCheck: boolean
  optimization: {
    minify: boolean
    treeshake: boolean
    compress: boolean
    splitChunks: boolean
    bundleAnalyzer: boolean
    removeUnusedCSS: boolean
    optimizeImages: boolean
  }
}

interface OptimizationConfigRuntime {
  minify: boolean
  treeshake: boolean
  compress: boolean
  splitChunks: boolean
  bundleAnalyzer: boolean
  removeUnusedCSS: boolean
  optimizeImages: boolean
}

interface AppConfigRuntime {
  name: string
  version: string
  env: string
  debug: boolean
}

interface ClientBuildRuntime {
  outDir: string
  sourceMaps: boolean
}

/** Augmented config type that resolves the spread-collapsed properties */
type ResolvedFluxStackConfig = FluxStackConfig & {
  build: BuildConfigRuntime
  optimization: OptimizationConfigRuntime
  app: AppConfigRuntime
  clientBuild: ClientBuildRuntime
}

/** Saída do `vite build` com RSC (client, rsc e ssr); o servidor lê daqui. */
const CLIENT_DIST = join('app', 'client', 'dist')

/** Pergunta se o servidor pode receber visitas, na porta em que ele escuta. O Dockerfile da raiz traz a mesma. */
const HEALTH_CHECK =
  'fetch("http://127.0.0.1:" + (process.env.PORT || 3000) + "/api/ready").then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))'

export class FluxStackBuilder {
  private config: ResolvedFluxStackConfig
  private bundler: Bundler
  private optimizer: Optimizer
  private pluginRegistry?: PluginRegistry | undefined

  constructor(config: FluxStackConfig, pluginRegistry?: PluginRegistry) {
    this.config = config as ResolvedFluxStackConfig
    this.pluginRegistry = pluginRegistry

    const optimization = this.config.optimization || {
      minify: true,
      treeshake: true,
      compress: true,
      removeUnusedCSS: false,
      optimizeImages: false,
      bundleAnalyzer: false,
    }

    const buildCfg = this.config.build

    // Initialize bundler with configuration
    this.bundler = new Bundler({
      target: (buildCfg.target ?? 'bun') as 'bun' | 'node' | 'docker',
      outDir: buildCfg.outDir ?? 'dist',
      sourceMaps: buildCfg.sourceMaps ?? false,
      minify: (optimization.minify as boolean) ?? true,
      external: buildCfg.external || [],
    })

    // Initialize optimizer with configuration
    this.optimizer = new Optimizer({
      treeshake: Boolean(optimization.treeshake ?? true),
      compress: Boolean(optimization.compress || false),
      removeUnusedCSS: Boolean(optimization.removeUnusedCSS || false),
      optimizeImages: Boolean(optimization.optimizeImages || false),
      bundleAnalysis: Boolean(optimization.bundleAnalyzer || false),
    })
  }

  async buildClient(): Promise<BundleResult> {
    const result = await this.bundler.bundleClient({
      env: {
        VITE_BUILD_OUTDIR: this.config.clientBuild.outDir ?? 'dist/client',
        VITE_BUILD_SOURCEMAPS: (this.config.clientBuild.sourceMaps ?? false).toString(),
      },
    })
    if (!result.success) return result
    const error = await this.prerender()
    return error === null ? result : { ...result, success: false, error }
  }

  /** Gera as páginas do build RSC. Devolve o motivo da falha, ou null. */
  private async prerender(): Promise<string | null> {
    // SPA: a pasta pode ser sobra de um build com RSC.
    if (!pluginsConfig.rscEnabled || !existsSync(join(CLIENT_DIST, 'rsc', 'index.js'))) return null
    if (!pluginsConfig.rscPrerender) {
      buildLogger.step('Páginas não geradas (RSC_PRERENDER=false)')
      return null
    }
    buildLogger.step('Gerando páginas...')
    const child = Bun.spawn({
      cmd: [process.execPath, join(import.meta.dirname, 'prerender.ts')],
      cwd: process.cwd(),
      stdout: 'pipe',
      stderr: 'pipe',
      env: { ...process.env, NODE_ENV: 'production' },
    })
    const [stdout, stderr, exitCode] = await Promise.all([
      new Response(child.stdout).text(),
      new Response(child.stderr).text(),
      child.exited,
    ])
    const message = stdout.split(RESULT_MARK)[1]?.trim()
    if (exitCode === 0 && message) {
      buildLogger.success(message)
      return null
    }
    const error = message || stderr.trim() || `geração de páginas terminou com código ${exitCode}`
    buildLogger.error(error)
    return error
  }

  /** Começa a conferir os tipos. O que ela devolve espera o fim e diz o motivo da falha, ou null. */
  private startTypeCheck(enabled: boolean): () => Promise<string | null> {
    const check = enabled ? startTypeCheck() : null
    if (!check) {
      buildLogger.step(enabled ? 'Tipos não conferidos: o TypeScript não está instalado' : 'Tipos não conferidos')
      return async () => null
    }
    return async () => {
      const waitingSince = Date.now()
      const { errors, durationMs } = await check
      const time = buildLogger.formatDuration(durationMs)
      if (errors === null) {
        const extra = buildLogger.formatDuration(Date.now() - waitingSince)
        buildLogger.success(`Tipos conferidos em ${time}, junto com o resto (${extra} a mais no build)`)
        return null
      }
      buildLogger.error(`Erro de tipo:\n${errors}`)
      buildLogger.info('Para gerar mesmo assim: bun run build --skip-type-check, ou BUILD_TYPE_CHECK=false')
      return 'Erro de tipo'
    }
  }

  async buildServer() {
    return await this.bundler.bundleServer('app/server/index.ts')
  }

  async buildExecutable(outputName?: string, options?: import('../types/build').BundleOptions) {
    // Use app name from config as default, fallback to "FluxStack"
    const name = outputName || this.config.app.name || 'FluxStack'
    return await this.bundler.compileToExecutable('app/server/index.ts', name, options)
  }

  async createDockerFiles() {
    buildLogger.section('Docker Configuration', '🐳')

    const distDir = this.config.build.outDir ?? 'dist'
    buildLogger.step(`Output directory: ${distDir}`)

    // Ensure dist directory exists
    if (!existsSync(distDir)) {
      buildLogger.step(`Creating directory: ${distDir}`)
      mkdirSync(distDir, { recursive: true })
      buildLogger.success('Directory created successfully')
    } else {
      buildLogger.success('Directory already exists')
    }

    // Get current Bun version for Docker image
    const bunVersion = typeof Bun !== 'undefined' ? Bun.version : '1.3'

    // Dockerfile optimizado para produção
    const dockerfile = `# FluxStack Production Docker Image
FROM oven/bun:${bunVersion}-alpine AS production

# Create non-root user
RUN addgroup -g 1001 -S fluxstack && \\
    adduser -S fluxstack -u 1001 -G fluxstack && \\
    mkdir -p /app/data /app/uploads && chown -R fluxstack:fluxstack /app
USER fluxstack
WORKDIR /app

# Only what the built server imports, at the exact versions used in the build.
# Files are created with the right owner: a chown later would store them twice.
COPY --chown=fluxstack:fluxstack package.json ./
RUN bun install --production && rm -rf ~/.bun

# Copy built application
COPY --chown=fluxstack:fluxstack . .

# Secrets come in at run time, never in the image. To keep open tabs working across versions, set
# LIVE_STATE_SECRET and RSC_ACTIONS_KEY (each one: openssl rand -base64 32)
ENV NODE_ENV=production
ENV PORT=3000

# Ready to take visits, not just running: see app/server/ready.ts
HEALTHCHECK --interval=30s --timeout=10s --start-period=40s --retries=3 \\
  CMD bun -e '${HEALTH_CHECK}'

# Expose port
EXPOSE 3000

# Start the application
CMD ["bun", "run", "index.js"]
`

    // docker-compose.yml para deploy rápido
    const dockerCompose = `version: '3.8'

services:
  fluxstack:
    build: .
    ports:
      - "3000:3000"
    env_file: .env
    environment:
      - NODE_ENV=production
      - PORT=3000
    # O que não pode sumir na troca do contêiner: o banco SQLite e os arquivos recebidos
    volumes:
      - data:/app/data
      - uploads:/app/uploads
    restart: unless-stopped
    # Mais que SHUTDOWN_TIMEOUT_MS: tempo de terminar os pedidos em andamento
    stop_grace_period: 15s
    deploy:
      resources:
        limits:
          memory: 512M
        reservations:
          memory: 256M

  # Opcional: adicionar nginx reverse proxy
  # nginx:
  #   image: nginx:alpine
  #   ports:
  #     - "80:80"
  #   volumes:
  #     - ./nginx.conf:/etc/nginx/nginx.conf
  #   depends_on:
  #     - fluxstack
  #   restart: unless-stopped

volumes:
  data:
  uploads:
`

    // .dockerignore otimizado
    const dockerignore = `node_modules
.git
.gitignore
README.md
# Segredos entram ao rodar (env_file), nunca na imagem
.env
.env.*
npm-debug.log*
yarn-debug.log*
yarn-error.log*
.DS_Store
*.log
coverage
.nyc_output
.vscode
.idea
*.swp
*.swo
`

    // Escrever arquivos no dist
    try {
      buildLogger.step('Writing Dockerfile...')
      writeFileSync(join(distDir, 'Dockerfile'), dockerfile)
      buildLogger.step('Writing docker-compose.yml...')
      writeFileSync(join(distDir, 'docker-compose.yml'), dockerCompose)
      buildLogger.step('Writing .dockerignore...')
      writeFileSync(join(distDir, '.dockerignore'), dockerignore)
    } catch (error) {
      buildLogger.error(`Error writing Docker files: ${error}`)
      throw error
    }

    // A imagem usa só esta pasta: leva junto o cliente e as páginas geradas.
    if (existsSync(CLIENT_DIST)) {
      const target = join(distDir, CLIENT_DIST)
      rmSync(target, { recursive: true, force: true })
      cpSync(CLIENT_DIST, target, { recursive: true })
      buildLogger.success('Client build and prerendered pages copied')
    }

    // As migrações são lidas do disco ao abrir o banco: vão para o mesmo caminho dentro do build.
    if (existsSync(MIGRATIONS_DIR)) {
      const target = join(distDir, MIGRATIONS_DIR)
      rmSync(target, { recursive: true, force: true })
      cpSync(MIGRATIONS_DIR, target, { recursive: true })
      buildLogger.success('Database migrations copied')
    }

    // Copiar .env ou criar um de exemplo
    const envPath = join(process.cwd(), '.env')
    const envExamplePath = join(process.cwd(), '.env.example')
    const distEnvPath = join(distDir, '.env')

    buildLogger.step('Configuring environment files...')

    if (existsSync(envPath)) {
      // Read .env content
      let envContent = readFileSync(envPath, 'utf-8')
      // Replace development with production
      envContent = envContent.replace(/NODE_ENV=development/g, 'NODE_ENV=production')
      envContent = envContent.replace(/VITE_NODE_ENV=development/g, 'VITE_NODE_ENV=production')
      // Write to dist
      writeFileSync(distEnvPath, envContent)
      buildLogger.success('Environment file copied (NODE_ENV=production)')
    } else if (existsSync(envExamplePath)) {
      copyFileSync(envExamplePath, distEnvPath)
      buildLogger.success('Example environment file copied')
    } else {
      // Criar um .env básico para produção
      const defaultEnv = `NODE_ENV=production
PORT=3000
LOG_LEVEL=info
`
      writeFileSync(distEnvPath, defaultEnv)
      buildLogger.success('Default environment file created')
    }

    // Só o que o servidor pronto usa: o resto do node_modules já cumpriu o papel no build.
    const { name = 'fluxstack-app', version = '1.0.0' } = existsSync('package.json')
      ? (JSON.parse(readFileSync('package.json', 'utf-8')) as { name?: string; version?: string })
      : {}
    const dependencies = runtimeDependencies(
      [distDir, join(CLIENT_DIST, 'rsc'), join(CLIENT_DIST, 'ssr')],
      BUILD_ONLY_PACKAGES,
    )
    writeFileSync(
      join(distDir, 'package.json'),
      `${JSON.stringify({ name, version, private: true, type: 'module', dependencies }, null, 2)}\n`,
    )
    buildLogger.success(`package.json: ${Object.keys(dependencies).length} runtime dependencies`)

    buildLogger.success('Docker configuration completed')
  }

  async build({ typeCheck = this.config.build.typeCheck ?? true } = {}): Promise<BuildResult> {
    buildLogger.header('⚡ FluxStack Build')
    buildLogger.startTimer()

    const startTime = Date.now()

    const buildContext: BuildContext = {
      target: this.config.build.target ?? 'bun',
      outDir: this.config.build.outDir ?? 'dist',
      mode: (this.config.build.mode ?? 'production') as 'development' | 'production',
      config: this.config,
    }

    try {
      // Execute onBeforeBuild hooks
      await this.executePluginHooks('onBeforeBuild', buildContext)

      // Pre-build checks (version sync, etc.)
      await this.runPreBuildChecks()

      // Validate configuration
      await this.validateConfig()
      this.checkPages()

      // Clean output directory if requested
      if (this.config.build.clean) {
        this.clean()
      }

      // Execute onBuild hooks
      await this.executePluginHooks('onBuild', buildContext)

      this.bundler.writeLiveLists()
      const typeErrors = this.startTypeCheck(typeCheck)

      // Build client and server
      const clientResult = await this.buildClient()
      const serverResult = await this.buildServer()
      const typeError = await typeErrors()

      // Check if builds were successful
      if (!clientResult.success || !serverResult.success || typeError) {
        const errorMessage = clientResult.error || serverResult.error || typeError || 'Build failed'

        // Execute onBuildError hooks
        const buildErrorContext: BuildErrorContext = {
          error: new Error(errorMessage),
        }
        await this.executePluginHooks('onBuildError', buildErrorContext)

        return {
          success: false,
          duration: Date.now() - startTime,
          outputFiles: [],
          warnings: [],
          errors: [
            {
              message: errorMessage,
              code: 'BUILD_FAILED',
            },
          ],
          stats: {
            totalSize: 0,
            gzippedSize: 0,
            chunkCount: 0,
            assetCount: 0,
            entryPoints: [],
            dependencies: [],
          },
        }
      }

      // Process assets and execute onBuildAsset hooks
      await this.processAssets(this.config.build.outDir ?? 'dist')

      // Optimize build if enabled
      let optimizationResult: Awaited<ReturnType<typeof this.optimizer.optimize>> | undefined
      if (this.config.build.optimize) {
        optimizationResult = await this.optimizer.optimize(this.config.build.outDir ?? 'dist')
      }

      // Create Docker files
      await this.createDockerFiles()

      const duration = Date.now() - startTime

      // Execute onBuildComplete hooks
      await this.executePluginHooks('onBuildComplete', buildContext)

      const assets = join(CLIENT_DIST, pluginsConfig.rscEnabled ? 'client/assets' : 'assets')
      const assetCount = existsSync(assets) ? readdirSync(assets).filter((file) => !/\.(br|gz)$/.test(file)).length : 0

      // Print build summary
      buildLogger.summary('Build Completed Successfully', [
        { label: 'Build Time', value: buildLogger.formatDuration(duration), highlight: true },
        { label: 'Output Directory', value: this.config.build.outDir ?? 'dist' },
        { label: 'Client Assets', value: assetCount },
        { label: 'Total Size', value: buildLogger.formatSize(optimizationResult?.optimizedSize || 0) },
        {
          label: 'Compression',
          value: optimizationResult?.compressionRatio ? `${optimizationResult.compressionRatio.toFixed(2)}%` : 'N/A',
        },
        { label: 'Docker Ready', value: '✓', highlight: true },
      ])

      return {
        success: true,
        duration,
        outputFiles: [],
        warnings: [],
        errors: [],
        stats: {
          totalSize: optimizationResult?.optimizedSize || 0,
          gzippedSize: 0,
          chunkCount: 0,
          assetCount,
          entryPoints: [serverResult.entryPoint || ''].filter(Boolean),
          dependencies: [],
        },
      }
    } catch (error) {
      const duration = Date.now() - startTime
      const errorMessage = error instanceof Error ? error.message : 'Unknown build error'

      buildLogger.error(`Build failed: ${errorMessage}`)

      // Execute onBuildError hooks
      const buildErrorContext: BuildErrorContext = {
        error: error instanceof Error ? error : new Error(errorMessage),
      }
      await this.executePluginHooks('onBuildError', buildErrorContext)

      return {
        success: false,
        duration,
        outputFiles: [],
        warnings: [],
        errors: [
          {
            message: errorMessage,
            code: 'BUILD_EXCEPTION',
            ...(error instanceof Error && error.stack !== undefined ? { stack: error.stack } : {}),
          },
        ],
        stats: {
          totalSize: 0,
          gzippedSize: 0,
          chunkCount: 0,
          assetCount: 0,
          entryPoints: [],
          dependencies: [],
        },
      }
    }
  }

  private async runPreBuildChecks(): Promise<void> {
    try {
      // Import and run version sync silently
      const { syncVersion } = await import('../utils/sync-version')
      syncVersion(true) // Pass true for silent mode
    } catch {
      // Silently handle pre-build check failures
      // Don't fail the build for pre-build check failures
    }
  }

  /** Aqui, e não só na tabela de rotas: com RSC_PRERENDER=false o build não chega a abri-la. */
  private checkPages(): void {
    const pages = join('app', 'client', 'src', 'pages')
    if (!pluginsConfig.rscEnabled || !existsSync(pages)) return
    const files = readdirSync(pages, { recursive: true, encoding: 'utf8' }).filter((file) => file.endsWith('.tsx'))
    assertOnePagePerAddress(files.map((file) => `/pages/${file.replace(/\\/g, '/')}`))
  }

  private async validateConfig(): Promise<void> {
    // Validate build configuration
    if (!this.config.build.outDir) {
      throw new Error('Build output directory not specified')
    }

    if (!this.config.build.target) {
      throw new Error('Build target not specified')
    }
  }

  private clean(): void {
    buildLogger.step('Cleaning output directory...')
    const refused = cleanOutDir(this.config.build.outDir)
    if (refused) buildLogger.warn(`Output directory not cleaned: ${refused}`)
  }

  /**
   * Execute plugin hooks for build process
   */
  private async executePluginHooks(hookName: string, context: unknown): Promise<void> {
    if (!this.pluginRegistry) return

    const loadOrder = this.pluginRegistry.getLoadOrder()

    for (const pluginName of loadOrder) {
      const plugin = this.pluginRegistry.get(pluginName)
      if (!plugin) continue

      const hookFn = plugin[hookName]
      if (typeof hookFn === 'function') {
        try {
          await hookFn(context)
        } catch (error) {
          buildLogger.error(
            `Plugin '${pluginName}' ${hookName} hook failed: ${error instanceof Error ? error.message : String(error)}`,
          )
        }
      }
    }
  }

  /**
   * Process build assets and execute onBuildAsset hooks
   */
  private async processAssets(outDir: string): Promise<void> {
    if (!this.pluginRegistry) return
    if (!existsSync(outDir)) return

    try {
      const processDirectory = async (dir: string) => {
        const entries = readdirSync(dir, { withFileTypes: true })

        for (const entry of entries) {
          const fullPath = join(dir, entry.name)

          if (entry.isDirectory()) {
            await processDirectory(fullPath)
          } else if (entry.isFile()) {
            const stat = statSync(fullPath)
            const assetType = this.getAssetType(entry.name)

            const assetContext: BuildAssetContext = {
              assetPath: fullPath,
              assetType,
              size: stat.size,
            }

            await this.executePluginHooks('onBuildAsset', assetContext)
          }
        }
      }

      await processDirectory(outDir)
    } catch (error) {
      buildLogger.warn(`Failed to process assets: ${error instanceof Error ? error.message : String(error)}`)
    }
  }

  /**
   * Determine asset type from file extension
   */
  private getAssetType(filename: string): 'js' | 'css' | 'html' | 'image' | 'font' | 'other' {
    const ext = filename.split('.').pop()?.toLowerCase()

    if (ext === 'js' || ext === 'mjs' || ext === 'cjs') return 'js'
    if (ext === 'css') return 'css'
    if (ext === 'html' || ext === 'htm') return 'html'
    if (ext === 'png' || ext === 'jpg' || ext === 'jpeg' || ext === 'gif' || ext === 'svg' || ext === 'webp')
      return 'image'
    if (ext === 'woff' || ext === 'woff2' || ext === 'ttf' || ext === 'eot' || ext === 'otf') return 'font'

    return 'other'
  }
}
