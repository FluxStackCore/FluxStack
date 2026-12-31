import { describe, expect, it } from 'vitest'
import { fluxStackConfig, jobsConfig, monitoringConfig } from '@config'

describe('acompanhamento e tarefas', () => {
  it('sem token e sem aviso de lentidão fora de produção', () => {
    expect(monitoringConfig.token).toBe('')
    expect(monitoringConfig.slowRequestMs).toBe(0)
    expect(fluxStackConfig.monitoring).toBe(monitoringConfig)
  })

  it('padrões da fila', () => {
    expect(jobsConfig).toMatchObject({ concurrency: 5, retrySeconds: 10 })
  })
})
