/**
 * Build Configuration
 * Server build and optimization settings
 */

import { defineNestedConfig, config } from '../define'
import { projectChoice } from '../project'

const isProduction = process.env.NODE_ENV === 'production'
const isDevelopment = process.env.NODE_ENV !== 'production'

/**
 * Build optimization schema
 */
const optimizationSchema = {
  compress: config.boolean('BUILD_COMPRESS', isProduction),
  bundleAnalyzer: config.boolean('BUILD_BUNDLE_ANALYZER', false),
} as const

/**
 * Build configuration schema
 */
const buildSchema = {
  target: config.enum('BUILD_TARGET', ['bun', 'node', 'docker'] as const, 'bun', true),
  outDir: config.string('BUILD_OUT_DIR', 'dist', true),
  sourceMaps: config.boolean('BUILD_SOURCE_MAPS', isDevelopment),
  clean: config.boolean('BUILD_CLEAN', true),
  mode: config.enum('BUILD_MODE', ['development', 'production'] as const, isProduction ? 'production' : 'development'),
  external: config.array('BUILD_EXTERNAL', []),
  optimize: config.boolean('BUILD_OPTIMIZE', true),
  /** `bun run build` falha com erro de tipo. */
  typeCheck: config.boolean('BUILD_TYPE_CHECK', true),
  /**
   * Link para página que não existe é erro de tipo. Sem a variável, vale `"fluxstack": { "typedLinks": true }` do
   * package.json, que o gerador escreve nos projetos novos.
   */
  typedLinks: config.boolean('TYPED_LINKS', projectChoice('typedLinks') === true),
  /** `dev` e `build` avisam, uma vez por dia, de falha de segurança conhecida nas dependências. */
  securityCheck: config.boolean('SECURITY_CHECK', true),
} as const

/**
 * Export build config (nested with optimization)
 */
export const buildConfig = defineNestedConfig({
  build: buildSchema,
  optimization: optimizationSchema,
})

// Export types
export type BuildConfig = typeof buildConfig.build
export type OptimizationConfig = typeof buildConfig.optimization
export type BuildFullConfig = typeof buildConfig

// Export default
export default buildConfig
