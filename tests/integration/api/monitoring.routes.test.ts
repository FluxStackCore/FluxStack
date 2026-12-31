import { afterEach, describe, expect, it } from 'vitest'
import { Elysia } from 'elysia'
import { monitoringRoutes } from '@app/server/routes/monitoring.routes'
import { monitoringConfig } from '@config'
import { hasServiceToken } from '@core/server/http/service-token'
import { jobs } from '@core/server/jobs'

const app = new Elysia({ prefix: '/api' }).use(monitoringRoutes)
const config = monitoringConfig as { token: string }
const call = (path: string, token?: string, method = 'GET') =>
  app.handle(
    new Request(`http://localhost/api${path}`, { method, headers: token ? { authorization: `Bearer ${token}` } : {} }),
  )
afterEach(() => void (config.token = ''))

describe('rotas de acompanhamento', () => {
  it('com token definido, só com ele', async () => {
    config.token = 'segredo'
    for (const [path, method] of [['/metrics'], ['/jobs'], ['/jobs/1/retry', 'POST']] as const) {
      expect((await call(path, undefined, method)).status, path).toBe(403)
      expect((await call(path, 'errado', method)).status, path).toBe(403)
      expect((await call(path, 'segredo', method)).status, path).not.toBe(403)
    }
  })

  it('sem token, fechadas em produção', () => {
    expect(hasServiceToken(undefined, '', 'production')).toBe(false)
    expect(hasServiceToken('Bearer ', '', 'production')).toBe(false)
    expect(hasServiceToken(undefined, '', 'development')).toBe(true)
  })

  it('métricas em texto, no formato do Prometheus', async () => {
    const response = await call('/metrics')
    expect(response.headers.get('content-type')).toBe('text/plain; version=0.0.4; charset=utf-8')
    const text = await response.text()
    expect(text).toMatch(/^fluxstack_jobs_waiting \d+$/m)
    expect(text).toMatch(/^process_resident_memory_bytes \d+$/m)
    for (const line of text.trimEnd().split('\n'))
      expect(line).toMatch(/^(# (HELP|TYPE) \w+ .+|\w+(\{.+\})? [\d.e+-]+)$/)
  })

  it('mostra as tarefas que falharam e as manda de novo', async () => {
    const job = jobs.define({ name: 'quebrada', attempts: 1, run: () => Promise.reject(new Error('sem rede')) })
    jobs.start()
    await job.enqueue()
    await new Promise((resolve) => setTimeout(resolve, 50))
    const { failures, failed } = (await (await call('/jobs')).json()) as { failures: { id: number }[]; failed: number }
    expect(failed).toBe(1)
    expect(failures[0]).toMatchObject({ name: 'quebrada', attempts: 1, error: 'sem rede' })
    expect((await call(`/jobs/${failures[0]!.id}/retry`, undefined, 'POST')).status).toBe(200)
    expect((await call('/jobs/999/retry', undefined, 'POST')).status).toBe(404)
    await jobs.stop(100)
  })
})
