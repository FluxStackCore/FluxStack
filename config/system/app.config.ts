/**
 * Application Configuration
 * Core application settings and metadata
 */

import { defineConfig, config } from '../../core/config/define'

/**
 * App configuration schema
 */
export const appConfig = defineConfig({
  // Application metadata
  name: config.string('APP_NAME', 'fluxstack-app', true),
  /** Versão do app: aparece na documentação em /swagger. */
  version: config.string('APP_VERSION', '1.0.0', true),
  env: config.enum('NODE_ENV', ['development', 'production', 'test'] as const, 'development', false),

  /** Endereço público do site, sem barra no fim. Completa canonical, og:image e sitemap.xml. */
  url: config.string('APP_URL', ''),
  /** Idioma das páginas (`<html lang>`). */
  lang: config.string('APP_LANG', 'pt-BR'),

  // Runtime mode (set by CLI: --backend-only, --frontend-only)
  mode: config.enum('FLUXSTACK_MODE', ['full-stack', 'backend-only', 'frontend-only'] as const, 'full-stack', false),
})

// Export type
export type AppConfig = typeof appConfig

export default appConfig
