import { statSync, readdirSync } from 'fs'
import { join, extname } from 'path'
import { compressFiles } from '../server/http/assets'
import type { OptimizationResult } from '../types/build'
import { buildLogger } from '../utils/build-logger'

export interface OptimizerConfig {
  compress: boolean
  bundleAnalysis: boolean
}

export class Optimizer {
  private config: OptimizerConfig

  constructor(config: OptimizerConfig) {
    this.config = config
  }

  async optimize(buildPath: string): Promise<OptimizationResult> {
    buildLogger.section('Otimização do build', '🔧')

    const startTime = Date.now()
    const results: OptimizationResult = {
      success: true,
      duration: 0,
      originalSize: 0,
      optimizedSize: 0,
      compressionRatio: 0,
      optimizations: [],
    }

    try {
      // Get original size
      results.originalSize = await this.calculateDirectorySize(buildPath)
      buildLogger.step(`Tamanho original: ${buildLogger.formatSize(results.originalSize)}`)

      // Apply optimizations (minification removed for compatibility)

      if (this.config.compress) {
        await this.compressAssets(buildPath, results)
      }

      if (this.config.bundleAnalysis) {
        await this.analyzeBundles(buildPath, results)
      }

      // Calculate final size and compression ratio
      results.optimizedSize = await this.calculateDirectorySize(buildPath)
      results.compressionRatio =
        results.originalSize > 0 ? ((results.originalSize - results.optimizedSize) / results.originalSize) * 100 : 0

      results.duration = Date.now() - startTime

      buildLogger.success(`Otimização concluída em ${buildLogger.formatDuration(results.duration)}`)

      // Create optimization summary table
      const optimizationData = results.optimizations.map((opt) => ({
        type: opt.type,
        description: opt.description,
        saved: buildLogger.formatSize(opt.sizeSaved),
      }))

      if (optimizationData.length > 0) {
        buildLogger.table(
          [
            { header: 'Otimização', key: 'type', width: 20, align: 'left', color: 'cyan' },
            { header: 'Descrição', key: 'description', width: 35, align: 'left' },
            { header: 'Economia', key: 'saved', width: 12, align: 'right', color: 'green' },
          ],
          optimizationData,
        )
      }

      return results
    } catch (error) {
      results.success = false
      results.duration = Date.now() - startTime
      results.error = error instanceof Error ? error.message : 'Erro desconhecido na otimização'

      buildLogger.error(`A otimização falhou: ${results.error}`)
      return results
    }
  }

  // Minification methods removed for compatibility with Bun bundler

  /** Só o que o navegador baixa. O servidor escolhe a versão a mandar (core/server/http/assets.ts). */
  private async compressAssets(buildPath: string, results: OptimizationResult): Promise<void> {
    buildLogger.step('Compactando os arquivos...')
    let files = 0
    let saved = 0
    // Páginas no servidor (o Vite escreve em app/client/dist) e SPA (na pasta do build).
    for (const dir of [join('app', 'client', 'dist', 'client'), join(buildPath, 'client')]) {
      const result = await compressFiles(dir)
      files += result.files
      saved += result.before - result.after
    }
    buildLogger.success(`${files} arquivos compactados (br, gzip)`)
    results.optimizations.push({
      type: 'compression',
      description: `${files} arquivos menores para baixar`,
      sizeSaved: saved,
    })
  }

  private async analyzeBundles(buildPath: string, results: OptimizationResult): Promise<void> {
    buildLogger.step('Analisando os pacotes...')

    const files = this.getFilesRecursively(buildPath)
    const jsFiles = files.filter((f) => extname(f) === '.js')

    let totalJSSize = 0
    for (const file of jsFiles) {
      totalJSSize += statSync(file).size
    }

    results.optimizations.push({
      type: 'bundle-analysis',
      description: `${jsFiles.length} pacotes JS analisados (${(totalJSSize / 1024).toFixed(2)} KB no total)`,
      sizeSaved: 0,
    })
  }

  private async calculateDirectorySize(dirPath: string): Promise<number> {
    const files = this.getFilesRecursively(dirPath)
    let totalSize = 0

    for (const file of files) {
      try {
        totalSize += statSync(file).size
      } catch {
        // Ignore files that can't be read
      }
    }

    return totalSize
  }

  private getFilesRecursively(dir: string): string[] {
    const files: string[] = []

    try {
      const items = readdirSync(dir, { withFileTypes: true })

      for (const item of items) {
        const fullPath = join(dir, item.name)

        if (item.isDirectory()) {
          files.push(...this.getFilesRecursively(fullPath))
        } else {
          files.push(fullPath)
        }
      }
    } catch {
      // Ignore directories that can't be read
    }

    return files
  }
}
