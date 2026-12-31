/** Pronto para receber visitas (`/api/ready`), que é mais do que estar ligado (`/api/health`). */
import { describeError } from '@core/utils/describe-error'
import { processSingleton } from '@core/utils/process-singleton'
import { serverLog } from '@core/utils/server-log'

export interface ReadyCheckOptions {
  /** Quanto esperar, em ms, antes de dar por falha. Padrão: 2000. */
  timeout?: number
}

export interface ReadyReport {
  ready: boolean
  /** Só o nome e o resultado: a rota é pública, e o motivo da falha vai para o log. */
  checks: Record<string, 'ok' | 'failed'>
}

interface Check {
  run: () => unknown
  timeout: number
  /** A última falhou: o log avisa quando muda, e não a cada consulta da plataforma. */
  failing: boolean
}

const state = processSingleton('ready', () => ({
  checks: new Map<string, Check>(),
  stopping: false,
  /** Consultas ao mesmo tempo dividem uma conferência só. */
  current: undefined as Promise<ReadyReport> | undefined,
}))

async function passes(name: string, check: Check): Promise<boolean> {
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    const late = new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error(`não respondeu em ${check.timeout} ms`)), check.timeout)
    })
    await Promise.race([(async () => check.run())(), late])
    if (check.failing) serverLog.warn(`/api/ready: "${name}" voltou`)
    check.failing = false
  } catch (error) {
    if (!check.failing) serverLog.error(`/api/ready: "${name}" falhou: ${describeError(error)}`)
    check.failing = true
  } finally {
    clearTimeout(timer)
  }
  return !check.failing
}

async function runChecks(): Promise<ReadyReport> {
  const results = await Promise.all(
    [...state.checks].map(async ([name, check]) => [name, (await passes(name, check)) ? 'ok' : 'failed'] as const),
  )
  return { ready: results.every(([, result]) => result === 'ok'), checks: Object.fromEntries(results) }
}

export const ready = {
  /** Acrescenta uma conferência. Falha se `run` lançar, rejeitar ou passar do prazo. O mesmo nome substitui. */
  check(name: string, run: () => unknown, { timeout = 2000 }: ReadyCheckOptions = {}): void {
    state.checks.set(name, { run, timeout, failing: false })
  },

  /** Roda as conferências. Durante o desligamento nem precisa: a resposta é não. */
  async report(): Promise<ReadyReport> {
    if (!state.stopping) {
      state.current ??= runChecks().finally(() => (state.current = undefined))
      const report = await state.current
      if (!state.stopping) return report
    }
    return { ready: false, checks: {} }
  },

  /** O desligamento começou: a plataforma deve parar de mandar visitas. */
  stopping(): void {
    state.stopping = true
  },
}
