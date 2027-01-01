/**
 * Tipos e funções antigas de `@core/config`, mantidos para o código que ainda os importa. Use `@config`.
 * Os campos moram em `./system`.
 */

import type { FluxStackConfig } from './system/index'
import { fluxStackConfig } from './system/index'
import { env } from '@fluxstack/config'

const nodeEnv = (): string => env.get('NODE_ENV', 'development')
const helpers = {
  isDevelopment: () => nodeEnv() === 'development',
  isProduction: () => nodeEnv() === 'production',
  isTest: () => nodeEnv() === 'test',
}

// ============================================================================
// TYPE RE-EXPORTS (for backward compatibility)
// ============================================================================

/**
 * @deprecated Import from @config instead
 */
export type {
  FluxStackConfig,
  AppConfig,
  ServerConfig,
  ClientConfig,
  BuildConfig,
  ViteConfig,
  ClientBuildConfig,
  OptimizationConfig,
  CorsConfig,
  LoggerConfig,
  PluginsConfig,
  MonitoringConfig,
} from './system/index'

// Legacy type aliases
export type LogLevel = 'debug' | 'info' | 'warn' | 'error'
export type BuildTarget = 'bun' | 'node' | 'docker'
export type LogFormat = 'json' | 'pretty'
export type LoggingConfig = import('./system/index').LoggerConfig
export type PluginConfig = import('./system/index').PluginsConfig

// ============================================================================
// CONFIG LOADING FUNCTIONS (for backward compatibility)
// ============================================================================

/**
 * Get FluxStack configuration synchronously
 * @deprecated Use `import { fluxStackConfig } from '@config'` instead
 *
 * @example
 * ```ts
 * // ❌ Old way:
 * import { getConfigSync } from '@core/config'
 * const config = getConfigSync()
 *
 * // ✅ New way:
 * import { fluxStackConfig } from '@config'
 * console.log(fluxStackConfig.app.name)
 * ```
 */
export function getConfigSync(): FluxStackConfig {
  return fluxStackConfig
}

/**
 * Get FluxStack configuration asynchronously
 * @deprecated Use `import { fluxStackConfig } from '@config'` instead
 */
export async function getConfig(): Promise<FluxStackConfig> {
  return fluxStackConfig
}

// ============================================================================
// 🌍 ENVIRONMENT UTILITIES
// ============================================================================

/**
 * Get environment information
 * Used by core framework to set up context
 */
export function getEnvironmentInfo() {
  const getName = () => {
    if (helpers.isDevelopment()) return 'development'
    if (helpers.isProduction()) return 'production'
    if (helpers.isTest()) return 'test'
    return 'development'
  }

  return {
    name: getName(),
    isDevelopment: helpers.isDevelopment(),
    isProduction: helpers.isProduction(),
    isTest: helpers.isTest(),
  }
}
