/** Contadores e tempos em memória, no formato que o Prometheus lê. */
import { processSingleton } from '@core/utils/process-singleton'

/** Faixas de tempo, em ms. Cada uma conta o que durou até ela. */
const BUCKETS = [5, 10, 25, 50, 100, 250, 500, 1000, 2500, 5000, 10_000]

const FAMILIES = {
  http: {
    total: 'fluxstack_http_requests_total',
    duration: 'fluxstack_http_request_duration_seconds',
    result: 'status',
    help: 'Pedidos HTTP, por padrão de rota',
  },
  live: {
    total: 'fluxstack_live_actions_total',
    duration: 'fluxstack_live_action_duration_seconds',
    result: 'result',
    help: 'Actions de Live Components',
  },
  job: {
    total: 'fluxstack_jobs_total',
    duration: 'fluxstack_job_duration_seconds',
    result: 'result',
    help: 'Execuções de tarefas em segundo plano',
  },
} as const

type Family = keyof typeof FAMILIES
type Labels = Record<string, string>

interface Series {
  labels: Labels
  sum: number
  buckets: number[]
  results: Map<string, number>
}

const escapeValue = (value: string) => value.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '\\n')
const format = (labels: Labels) =>
  `{${Object.entries(labels)
    .map(([name, value]) => `${name}="${escapeValue(value)}"`)
    .join(',')}}`

export class Metrics {
  private readonly families: Record<Family, Map<string, Series>> = { http: new Map(), live: new Map(), job: new Map() }
  private readonly errors = new Map<string, number>()

  /** Os rótulos precisam ter poucos valores possíveis: o padrão da rota, nunca o endereço ou algo que veio do navegador. */
  record(family: Family, labels: Labels, result: string, ms: number): void {
    let key = ''
    for (const name in labels) key += `${labels[name]}\n`
    let series = this.families[family].get(key)
    if (!series) {
      series = { labels, sum: 0, buckets: new Array(BUCKETS.length + 1).fill(0), results: new Map() }
      this.families[family].set(key, series)
    }
    let slot = 0
    while (slot < BUCKETS.length && ms > BUCKETS[slot]!) slot++
    series.buckets[slot]!++
    series.sum += ms
    series.results.set(result, (series.results.get(result) ?? 0) + 1)
  }

  countError(source: string): void {
    this.errors.set(source, (this.errors.get(source) ?? 0) + 1)
  }

  /** `values`: números lidos na hora. */
  render(values: Record<string, number> = {}): string {
    const lines: string[] = []
    const head = (name: string, type: string, help: string) =>
      lines.push(`# HELP ${name} ${help}`, `# TYPE ${name} ${type}`)

    for (const family of Object.keys(FAMILIES) as Family[]) {
      const { total, duration, result, help } = FAMILIES[family]
      const all = [...this.families[family].values()]
      head(total, 'counter', help)
      for (const { labels, results } of all)
        for (const [value, count] of results) lines.push(`${total}${format({ ...labels, [result]: value })} ${count}`)
      head(duration, 'histogram', `${help}: tempo em segundos`)
      for (const { labels, sum, buckets } of all) {
        let count = 0
        buckets.forEach((amount, slot) => {
          count += amount
          const le = slot < BUCKETS.length ? String(BUCKETS[slot]! / 1000) : '+Inf'
          lines.push(`${duration}_bucket${format({ ...labels, le })} ${count}`)
        })
        lines.push(`${duration}_sum${format(labels)} ${sum / 1000}`, `${duration}_count${format(labels)} ${count}`)
      }
    }
    head('fluxstack_errors_total', 'counter', 'Erros inesperados, por onde aconteceram')
    for (const [source, count] of this.errors) lines.push(`fluxstack_errors_total${format({ source })} ${count}`)
    for (const [name, value] of Object.entries(values)) {
      head(name, name.endsWith('_total') ? 'counter' : 'gauge', name.replace(/_/g, ' '))
      lines.push(`${name} ${value}`)
    }
    return `${lines.join('\n')}\n`
  }
}

export const metrics = processSingleton('metrics', () => new Metrics())
