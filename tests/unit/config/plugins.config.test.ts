/**
 * Unit Tests for Plugins Configuration
 * Tests for config/plugins.config.ts
 */

import { describe, it, expect } from 'vitest'
import { pluginsConfig } from '@config'

describe('Plugins Configuration', () => {
  describe('Swagger Plugin Settings', () => {
    it('should have valid swagger title', () => {
      expect(pluginsConfig.swaggerTitle).toBeDefined()
      expect(typeof pluginsConfig.swaggerTitle).toBe('string')
    })

    it('should have valid swagger description', () => {
      expect(pluginsConfig.swaggerDescription).toBeDefined()
      expect(typeof pluginsConfig.swaggerDescription).toBe('string')
    })

    it('should have valid swagger path', () => {
      expect(pluginsConfig.swaggerPath).toBeDefined()
      expect(typeof pluginsConfig.swaggerPath).toBe('string')
      expect(pluginsConfig.swaggerPath).toMatch(/^\//)
    })
  })

  describe('Static Files Plugin Settings', () => {
    it('should have static files enabled flag', () => {
      expect(typeof pluginsConfig.staticFilesEnabled).toBe('boolean')
    })

    it('should have valid directory paths', () => {
      expect(typeof pluginsConfig.staticPublicDir).toBe('string')
      expect(typeof pluginsConfig.staticUploadsDir).toBe('string')
    })

    it('should have valid cache max age', () => {
      expect(typeof pluginsConfig.staticCacheMaxAge).toBe('number')
      expect(pluginsConfig.staticCacheMaxAge).toBeGreaterThanOrEqual(0)
    })

    it('should have boolean enable flags', () => {
      expect(typeof pluginsConfig.staticEnableUploads).toBe('boolean')
      expect(typeof pluginsConfig.staticEnablePublic).toBe('boolean')
    })
  })

  describe('Other Plugin Flags', () => {
    it('should have vite plugin flag', () => {
      expect(typeof pluginsConfig.viteEnabled).toBe('boolean')
    })
  })
})
