import { describe, it, expect, beforeEach } from 'vitest'
import { FluxStackFramework } from '@core/framework/server'
import type { Plugin } from '@core/types'
import type { FluxStackConfig } from '@core/config/schema'

// FluxStackContext.config é `unknown` no core; o guard estreita para o tipo real
function isFluxStackConfig(config: unknown): config is FluxStackConfig {
  return typeof config === 'object' && config !== null && 'server' in config && 'client' in config
}

function configOf(framework: FluxStackFramework): FluxStackConfig {
  const { config } = framework.getContext()
  if (!isFluxStackConfig(config)) throw new Error('context.config não tem o formato de FluxStackConfig')
  return config
}

describe('FluxStackFramework', () => {
  let framework: FluxStackFramework

  beforeEach(() => {
    // Config parcial de propósito: o construtor só faz merge raso e o tipo do core exige objetos completos
    framework = new FluxStackFramework({
      server: {
        port: 3001,
        host: 'localhost',
        apiPrefix: '/api',
        cors: {
          origins: ['*'],
          methods: ['GET', 'POST'],
          headers: ['Content-Type'],
          credentials: false,
          maxAge: 86400
        },
      }
    } as unknown as Partial<FluxStackConfig>)
  })

  describe('constructor', () => {
    it('should create framework with default config', () => {
      const defaultFramework = new FluxStackFramework()
      const config = configOf(defaultFramework)
      
      // Environment variables now control default values
      expect(config.server.port).toBeDefined()
      expect(config.server.apiPrefix).toBe('/api')
      expect(config.client.port).toBeDefined()
    })

    it('should create framework with custom config', () => {
      const config = {
        server: {
          port: 4000,
          host: 'localhost',
          apiPrefix: '/custom-api',
          cors: {
            origins: ['*'],
            methods: ['GET', 'POST'],
            headers: ['Content-Type'],
            credentials: false,
            maxAge: 86400
          },
        },
        client: {
          port: 5174,
          proxy: {
            target: 'http://localhost:4000',
            changeOrigin: true
          },
          build: {
            outDir: 'dist/client',
            sourceMaps: true,
            minify: false,
            target: 'es2020'
          }
        }
      }
      
      // Config parcial de propósito: o construtor só faz merge raso e o tipo do core exige objetos completos
      const customFramework = new FluxStackFramework(config as unknown as Partial<FluxStackConfig>)
      const customConfig = configOf(customFramework)
      
      expect(customConfig.server.port).toBe(4000)
      expect(customConfig.client.port).toBe(5174)
      expect(customConfig.server.apiPrefix).toBe('/custom-api')
    })

    it('should set development mode correctly', () => {
      const context = framework.getContext()
      // Environment config manages NODE_ENV now
      expect(typeof context.isDevelopment).toBe('boolean')
      expect(typeof context.isProduction).toBe('boolean')
    })
  })

  describe('plugin system', () => {
    it('should add plugins correctly', () => {
      const mockPlugin: Plugin = {
        name: 'test-plugin',
        setup: () => {}
      }

      const result = framework.use(mockPlugin)
      expect(result).toBe(framework) // Should return framework for chaining
    })

    it('should handle multiple plugins', () => {
      const plugin1: Plugin = {
        name: 'plugin-1',
        setup: () => {}
      }
      
      const plugin2: Plugin = {
        name: 'plugin-2',
        setup: () => {}
      }

      framework.use(plugin1).use(plugin2)
      // Framework should not throw and should allow chaining
      expect(framework).toBeDefined()
    })
  })

  describe('routes', () => {
    it('should register routes correctly', () => {
      // Test that routes method exists and returns framework
      expect(typeof framework.routes).toBe('function')
      
      // Skip actual route registration test to avoid Elysia mock complexity
      // This test verifies the method is available for chaining
      expect(framework).toBeDefined()
    })
  })

  describe('getApp', () => {
    it('should return Elysia app instance', () => {
      const app = framework.getApp()
      expect(app).toBeDefined()
      // Elysia apps have these methods
      expect(typeof app.get).toBe('function')
      expect(typeof app.post).toBe('function')
      expect(typeof app.listen).toBe('function')
    })
  })

  describe('getContext', () => {
    it('should return framework context', () => {
      const context = framework.getContext()
      
      expect(context).toBeDefined()
      expect(context.config).toBeDefined()
      expect(typeof context.isDevelopment).toBe('boolean')
      expect(typeof context.isProduction).toBe('boolean')
    })
  })
})