import { describe, expect, it } from 'vitest'
import { Metrics } from '@core/server/monitoring/metrics'

describe('métricas no formato do Prometheus', () => {
  it('conta por resultado e soma os tempos em faixas acumuladas', () => {
    const metrics = new Metrics()
    metrics.record('http', { method: 'GET', route: '/users/:id' }, '200', 7)
    metrics.record('http', { method: 'GET', route: '/users/:id' }, '200', 40)
    metrics.record('http', { method: 'GET', route: '/users/:id' }, '404', 20_000)
    const text = metrics.render()
    expect(text).toContain('# TYPE fluxstack_http_requests_total counter')
    expect(text).toContain('fluxstack_http_requests_total{method="GET",route="/users/:id",status="200"} 2')
    expect(text).toContain('fluxstack_http_requests_total{method="GET",route="/users/:id",status="404"} 1')
    expect(text).toContain('# TYPE fluxstack_http_request_duration_seconds histogram')
    const bucket = (le: string) =>
      `fluxstack_http_request_duration_seconds_bucket{method="GET",route="/users/:id",le="${le}"}`
    expect(text).toContain(`${bucket('0.005')} 0`)
    expect(text).toContain(`${bucket('0.01')} 1`)
    expect(text).toContain(`${bucket('0.05')} 2`)
    expect(text).toContain(`${bucket('10')} 2`)
    expect(text).toContain(`${bucket('+Inf')} 3`)
    expect(text).toContain('fluxstack_http_request_duration_seconds_sum{method="GET",route="/users/:id"} 20.047')
    expect(text).toContain('fluxstack_http_request_duration_seconds_count{method="GET",route="/users/:id"} 3')
    expect(text.endsWith('\n')).toBe(true)
  })

  it('escapa o texto dos rótulos', () => {
    const metrics = new Metrics()
    metrics.record('job', { job: 'a"b\\c\nd' }, 'ok', 1)
    expect(metrics.render()).toContain('fluxstack_jobs_total{job="a\\"b\\\\c\\nd",result="ok"} 1')
  })

  it('erros por origem', () => {
    const metrics = new Metrics()
    metrics.countError('page')
    metrics.countError('page')
    expect(metrics.render()).toContain('fluxstack_errors_total{source="page"} 2')
  })
})
