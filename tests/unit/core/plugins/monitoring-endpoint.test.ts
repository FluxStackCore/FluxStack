import { describe, expect, it } from 'vitest'
import { normalizeRuntimeMonitoringConfig } from '@core/plugins/built-in/monitoring'

describe('exportadores do monitoramento (MONITORING_EXPORTERS)', () => {
  it('lista vazia mantém o padrão, com /metrics ligado', () => {
    expect(normalizeRuntimeMonitoringConfig({ enabled: true, exporters: [] }).exporters).toBeUndefined()
  })

  it('nomes viram exportadores completos; objetos passam como estão', () => {
    const custom = { type: 'json', enabled: true, endpoint: '/metrics.json' }
    expect(normalizeRuntimeMonitoringConfig({ exporters: ['prometheus', custom] }).exporters).toEqual([
      expect.objectContaining({ type: 'prometheus', endpoint: '/metrics', enabled: true }),
      custom,
    ])
  })
})
