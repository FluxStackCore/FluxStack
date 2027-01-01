/** Acompanhar o site em produção. Guia: https://github.com/FluxStackCore/FluxStack/blob/main/LLMD/resources/monitoring.md */
import { monitoringConfig } from '../../config/system/monitoring.config'
import { isTrustProxyEnabled } from '../../utils/client-ip'
import { closeScope, currentScope, newScope, runInScope, type RequestScope } from '../../utils/request-scope'
import { serverLog } from '../../utils/server-log'
import type { WrapAction } from '@fluxstack/live'
import { isLiveError } from '@fluxstack/live'
import { jobs } from '../jobs'
import { getLiveServer } from '../live/live-server'
import { reportError } from './errors'
import { metrics } from './metrics'

export { errorsSent, onError, reportError, type ErrorHandler, type ErrorInfo } from './errors'
export { metrics } from './metrics'

const METHODS = new Set(['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'])
const TRUST_PROXY = isTrustProxyEnabled()

/** O id que o proxy já deu ao pedido. O texto vai para o log e a resposta: só letras, números e `._:-`. */
export function proxyRequestId(headers: Headers, trustProxy = TRUST_PROXY): string | undefined {
  const id = trustProxy ? headers.get('x-request-id') : null
  return id && /^[\w.:-]{1,64}$/.test(id) ? id : undefined
}

const SLOW_WARNING_EVERY_MS = 60_000
const warnedAt = new Map<string, number>()

const isSlow = (ms: number) => monitoringConfig.slowRequestMs > 0 && ms >= monitoringConfig.slowRequestMs

/** No máximo um aviso por minuto para cada rota: com o site inteiro lento, o log não vira o problema. */
function warnSlow(name: string, ms: number): void {
  const now = Date.now()
  if (now - (warnedAt.get(name) ?? 0) < SLOW_WARNING_EVERY_MS) return
  warnedAt.set(name, now)
  serverLog.warn(
    `Lento: ${name} levou ${Math.round(ms)} ms (aviso a partir de ${monitoringConfig.slowRequestMs} ms, um por minuto)`,
  )
}

function finishRequest(request: Request, scope: RequestScope, response: unknown): void {
  const ms = performance.now() - scope.startedAt
  // Endereço que não é de rota nenhuma, arquivo ou recusa: um nome só, ou endereços inventados encheriam a memória.
  const route = scope.route ?? '(other)'
  const method = METHODS.has(request.method) ? request.method : '(other)'
  metrics.record('http', { method, route }, String(response instanceof Response ? response.status : 101), ms)
  // O long polling dos Live Components espera de propósito.
  if (isSlow(ms) && !route.startsWith('/api/live/')) runInScope(scope, () => warnSlow(`${method} ${route}`, ms))
  // Se a pessoa sai antes de a página começar a chegar, o Bun não lê nem cancela o corpo: só o `signal` avisa.
  if (scope.giveUp && request.signal.aborted) scope.giveUp()
  else if (scope.giveUp) request.signal.addEventListener('abort', scope.giveUp, { once: true })
  closeScope(scope)
}

/** O texto de `/api/metrics`. */
export async function metricsText(): Promise<string> {
  const { waiting, running, failed } = await jobs.counts()
  const { user, system } = process.cpuUsage()
  return metrics.render({
    fluxstack_jobs_waiting: waiting,
    fluxstack_jobs_running: running,
    fluxstack_jobs_failed: failed,
    fluxstack_live_connections: getLiveServer()?.connectionManager.getSystemStats().totalConnections ?? 0,
    process_resident_memory_bytes: process.memoryUsage.rss(),
    process_cpu_seconds_total: (user + system) / 1e6,
    process_start_time_seconds: Math.round(Date.now() / 1000 - process.uptime()),
  })
}

/** Atende um pedido com id, medindo o tempo até a resposta começar a sair. `answered` ainda roda dentro do pedido. */
export function observeRequest(
  request: Request,
  handle: () => unknown,
  answered: (response: unknown) => void = () => {},
): unknown {
  const scope = newScope(proxyRequestId(request.headers))
  const finish = (response: unknown) => {
    runInScope(scope, () => answered(response))
    finishRequest(request, scope, response)
    return response
  }
  const response = runInScope(scope, handle)
  return response instanceof Promise ? response.then(finish) : finish(response)
}

/** O mesmo para cada action dos Live Components. `LiveError` é resposta esperada, não erro do servidor. */
export const observeAction: WrapAction = async ({ component, action }, run) => {
  const scope = newScope(currentScope()?.id)
  scope.route = `${component}.${action}`
  let result = 'ok'
  try {
    return await runInScope(scope, run)
  } catch (error) {
    result = 'error'
    if (!isLiveError(error)) runInScope(scope, () => reportError(error, { source: 'live' }))
    throw error
  } finally {
    const ms = performance.now() - scope.startedAt
    metrics.record('live', { component, action }, result, ms)
    if (isSlow(ms)) runInScope(scope, () => warnSlow(`${component}.${action}`, ms))
    closeScope(scope)
  }
}
