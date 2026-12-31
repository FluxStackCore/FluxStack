/**
 * Server Configuration
 * Server-specific settings (port, host, CORS, middleware)
 */

import { defineNestedConfig, config, integerBetween } from '../../core/config/define'

/**
 * CORS configuration schema
 */
const corsSchema = {
  origins: config.array('CORS_ORIGINS', ['http://localhost:3000', 'http://localhost:5173']),
  methods: config.array('CORS_METHODS', ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS']),
  headers: config.array('CORS_HEADERS', ['Content-Type', 'Authorization']),
  credentials: config.boolean('CORS_CREDENTIALS', false),
  maxAge: config.number('CORS_MAX_AGE', 86400),
} as const

/**
 * Server configuration schema
 */
const serverSchema = {
  // Server basics
  port: {
    type: 'number' as const,
    env: 'PORT',
    default: 3000,
    required: true,
    validate: (value: number) => {
      if (value < 1 || value > 65535) {
        return 'Port must be between 1 and 65535'
      }
      return true
    },
  },

  host: config.string('HOST', 'localhost', true),

  apiPrefix: {
    type: 'string' as const,
    env: 'API_PREFIX',
    default: '/api',
    validate: (value: string) => value.startsWith('/') || 'API prefix must start with /',
  },

  // Features
  enableRequestLogging: config.boolean('ENABLE_REQUEST_LOGGING', true),
  showBanner: config.boolean('SHOW_SERVER_BANNER', true),
  // Páginas, JS e CSS saem compactados (br/gzip) em produção. Desligue para deixar isso com o nginx.
  compression: config.boolean('HTTP_COMPRESSION', true),
  // Maior corpo aceito em qualquer rota (10 MB). Acima disso o servidor responde 413 sem ler.
  maxRequestBodyBytes: integerBetween('MAX_REQUEST_BODY_BYTES', 10_485_760, 1),
  // Segundos que uma resposta pode ficar sem enviar nada antes de a conexão ser cortada. 0 = sem limite; o Bun aceita até 255.
  idleTimeoutSeconds: integerBetween('SERVER_IDLE_TIMEOUT', 120, 0, 255),
  // Vários processos na mesma porta (só Linux). Desligado, uma porta ocupada impede o servidor de ligar.
  reusePort: config.boolean('SERVER_REUSE_PORT', false),
  // Quanto o desligamento espera os pedidos em andamento. O Docker mata em 10 s se não for avisado.
  // 0 = não espera. O máximo é o de um temporizador: acima dele, dispararia na hora.
  shutdownTimeoutMs: integerBetween('SHUTDOWN_TIMEOUT_MS', 8000, 0, 2_147_483_647),
} as const

/**
 * Export server config (nested with CORS)
 */
export const serverConfig = defineNestedConfig({
  server: serverSchema,
  cors: corsSchema,
})

// Export types
export type ServerConfig = typeof serverConfig.server
export type CorsConfig = typeof serverConfig.cors
export type ServerFullConfig = typeof serverConfig

// Export default
export default serverConfig
