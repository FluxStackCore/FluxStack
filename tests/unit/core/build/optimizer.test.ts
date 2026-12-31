import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, expect, it } from 'vitest'
import { buildConfig } from '@config'
import { Optimizer } from '@core/build/optimizer'

const dist = mkdtempSync(join(tmpdir(), 'fluxstack-otimizador-'))
afterAll(() => rmSync(dist, { recursive: true, force: true }))

it('não oferece otimização que não faz nada', () => {
  const options = Object.keys(buildConfig.optimization)
  for (const name of ['removeUnusedCSS', 'optimizeImages', 'treeshake']) expect(options).not.toContain(name)
})

it('com tudo ligado, compacta e mede o que o build gerou', async () => {
  mkdirSync(join(dist, 'client'))
  writeFileSync(join(dist, 'client', 'app.js'), 'console.log("oi")\n'.repeat(500))
  const result = await new Optimizer({ compress: true, bundleAnalysis: true }).optimize(dist)
  expect(result.success).toBe(true)
  expect(result.optimizations.map(({ type }) => type)).toEqual(['compression', 'bundle-analysis'])
  expect(result.optimizations[0]?.sizeSaved).toBeGreaterThan(0)
})
