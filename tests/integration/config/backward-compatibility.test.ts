/**
 * Backward Compatibility Tests
 * A forma de `fluxStackConfig`, que os plugins recebem em `context.config`
 */

import { describe, it, expect } from 'vitest'
import { config as fluxStackConfig } from '@config/fluxstack.config'
import type { FluxStackConfig } from '@config'

describe('Backward Compatibility', () => {
  describe('FluxStackConfig Type', () => {
    it('should export FluxStackConfig type from old location', () => {
      // Type check - should compile without errors
      const config: FluxStackConfig = fluxStackConfig

      expect(config).toBeDefined()
    })

    it('should have all required FluxStackConfig properties', () => {
      expect(fluxStackConfig.app).toBeDefined()
      expect(fluxStackConfig.server).toBeDefined()
      expect(fluxStackConfig.client).toBeDefined()
      expect(fluxStackConfig.build).toBeDefined()
      expect(fluxStackConfig.plugins).toBeDefined()
      expect(fluxStackConfig.logging).toBeDefined()
      expect(fluxStackConfig.monitoring).toBeDefined()
    })
  })

  describe('Config Structure Compatibility', () => {
    it('should maintain app config structure', () => {
      expect(fluxStackConfig.app.name).toBeDefined()
      expect(fluxStackConfig.app.version).toBeDefined()
      expect(typeof fluxStackConfig.app.name).toBe('string')
      expect(typeof fluxStackConfig.app.version).toBe('string')
    })

    it('should maintain server config structure', () => {
      expect(fluxStackConfig.server.port).toBeDefined()
      expect(fluxStackConfig.server.host).toBeDefined()
      expect(fluxStackConfig.server.cors).toBeDefined()

      expect(typeof fluxStackConfig.server.port).toBe('number')
      expect(typeof fluxStackConfig.server.host).toBe('string')
    })

    it('should maintain CORS config structure', () => {
      const cors = fluxStackConfig.server.cors

      expect(Array.isArray(cors.origins)).toBe(true)
      expect(Array.isArray(cors.methods)).toBe(true)
      expect(Array.isArray(cors.headers)).toBe(true)
      expect(typeof cors.credentials).toBe('boolean')
      expect(typeof cors.maxAge).toBe('number')
    })

    it('should maintain client config structure', () => {
      expect(fluxStackConfig.client.port).toBeDefined()
      expect(fluxStackConfig.client.build).toBeDefined()

      expect(typeof fluxStackConfig.client.port).toBe('number')
      // ℹ️ Proxy config removed - not needed in FluxStack architecture
    })

    it('should maintain build config structure', () => {
      expect(fluxStackConfig.build.target).toBeDefined()
      expect(fluxStackConfig.build.outDir).toBeDefined()
      expect(fluxStackConfig.build.optimization).toBeDefined()

      expect(typeof fluxStackConfig.build.target).toBe('string')
      expect(typeof fluxStackConfig.build.outDir).toBe('string')
      expect(typeof fluxStackConfig.build.optimization).toBe('object')
    })

    it('should maintain logging config structure', () => {
      expect(fluxStackConfig.logging.level).toBeDefined()
      expect(fluxStackConfig.logging.format).toBeDefined()

      expect(['debug', 'info', 'warn', 'error']).toContain(fluxStackConfig.logging.level)
      expect(['json', 'pretty']).toContain(fluxStackConfig.logging.format)
    })

    it('should maintain monitoring config structure', () => {
      expect(typeof fluxStackConfig.monitoring.slowRequestMs).toBe('number')
    })
  })

  describe('Values Consistency', () => {
    it('should compose values from new modular configs', async () => {
      // Import new configs to compare
      const { appConfig } = await import('../../../config/app.config')
      const { serverConfig } = await import('../../../config/server.config')

      // Values should match
      expect(fluxStackConfig.app.name).toBe(appConfig.name)
      expect(fluxStackConfig.app.version).toBe(appConfig.version)
      expect(fluxStackConfig.server.port).toBe(serverConfig.server.port)
      expect(fluxStackConfig.server.host).toBe(serverConfig.server.host)
    })
  })
})
