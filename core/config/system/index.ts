/**
 * A configuração do framework: cada arquivo desta pasta declara os campos de uma parte (porta, sessão, cache,
 * plugins...), com a variável do `.env` que os muda e o valor padrão. Os valores são lidos e conferidos ao carregar.
 *
 * O core importa daqui, por caminho relativo. O projeto importa de `@config` (`config/index.ts`), que reexporta estas
 * partes e soma as configurações dele.
 */

// Na ordem em que sempre foram carregados: com dois valores errados no .env, o erro mostrado é o mesmo de antes.
export { appConfig, type AppConfig } from './app.config'
export { serverConfig, type CorsConfig, type ServerConfig, type ServerFullConfig } from './server.config'
export { clientConfig, type ClientBuildConfig, type ClientConfig, type ViteConfig } from './client.config'
export { buildConfig, type BuildConfig, type BuildFullConfig, type OptimizationConfig } from './build.config'
export { loggerConfig, type LoggerConfig } from './logger.config'
export { pluginsConfig, type PluginsConfig } from './plugins.config'
export { monitoringConfig, type MonitoringConfig } from './monitoring.config'
export { jobsConfig, type JobsConfig } from './jobs.config'
export { databaseConfig, type DatabaseConfig } from './database.config'
export { authConfig, type AuthConfig } from './auth.config'
export { sessionConfig, type SessionConfig } from './session.config'
export { cacheConfig, type CacheConfig } from './cache.config'
export { csrfConfig, type CsrfConfig } from './csrf.config'
export { securityConfig, type SecurityConfig } from './security.config'

/** A forma antiga, numa peça só: é o que os plugins recebem em `context.config`. */
export { fluxStackConfig, type FluxStackConfig } from './fluxstack.config'
