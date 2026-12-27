/**
 * CORS — cálculo dos headers por request (função pura, testável).
 *
 * Regras (corrigem a auditoria de 2026-09-26):
 * - `Access-Control-Allow-Origin` tem UM valor: o Origin da request, refletido
 *   somente se estiver na allowlist. Nunca a lista inteira separada por vírgula.
 * - Sempre `Vary: Origin` (a resposta depende do Origin → caches não podem
 *   misturar respostas de origens diferentes).
 * - Lista vazia: `*` apenas quando `credentials=false`. Com `credentials=true`
 *   nenhuma origem é liberada (o browser proíbe `*` + credenciais, e refletir
 *   qualquer origem com credenciais equivaleria a desligar a proteção).
 * - `*` explícito na lista + `credentials=true`: responde `*` SEM
 *   `Allow-Credentials` (mesmo motivo).
 * - Methods/Headers/Max-Age só no preflight (OPTIONS + Access-Control-Request-Method).
 */

export interface CorsSettings {
  origins?: readonly string[] | undefined
  methods?: readonly string[] | undefined
  headers?: readonly string[] | undefined
  credentials?: boolean | undefined
  maxAge?: number | undefined
}

export interface CorsRequestInfo {
  /** Header `Origin` da request (ausente em same-origin/não-browser). */
  origin?: string | null
  /** Método HTTP da request. */
  method: string
  /** `Access-Control-Request-Method` (presente só em preflight). */
  requestMethod?: string | null
  /** `Access-Control-Request-Headers` (preflight). */
  requestHeaders?: string | null
}

export function isPreflight(req: CorsRequestInfo): boolean {
  return req.method.toUpperCase() === 'OPTIONS' && !!req.requestMethod
}

export function buildCorsHeaders(req: CorsRequestInfo, cors: CorsSettings): Record<string, string> {
  const headers: Record<string, string> = { Vary: 'Origin' }
  const origins = (cors.origins ?? []).filter(Boolean)
  const credentials = cors.credentials === true
  const origin = req.origin ?? undefined

  let allowOrigin: string | undefined
  let allowCredentials = false

  if (origins.length === 0) {
    if (!credentials) allowOrigin = '*'
  } else if (origin && origins.includes(origin)) {
    allowOrigin = origin
    allowCredentials = credentials
  } else if (origins.includes('*')) {
    allowOrigin = '*'
  }

  if (!allowOrigin) return headers

  headers['Access-Control-Allow-Origin'] = allowOrigin
  if (allowCredentials) headers['Access-Control-Allow-Credentials'] = 'true'

  if (isPreflight(req)) {
    const methods = cors.methods ?? []
    headers['Access-Control-Allow-Methods'] = methods.length > 0
      ? methods.join(', ')
      : String(req.requestMethod)
    const allowHeaders = cors.headers ?? []
    if (allowHeaders.length > 0) {
      headers['Access-Control-Allow-Headers'] = allowHeaders.join(', ')
    } else if (req.requestHeaders) {
      headers['Access-Control-Allow-Headers'] = req.requestHeaders
    }
    if (typeof cors.maxAge === 'number' && cors.maxAge > 0) {
      headers['Access-Control-Max-Age'] = String(cors.maxAge)
    }
  }

  return headers
}
