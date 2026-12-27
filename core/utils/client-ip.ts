/**
 * IP do cliente — só confia em headers de proxy quando explicitamente habilitado.
 *
 * `X-Forwarded-For`, `X-Real-IP` e `CF-Connecting-IP` são headers que QUALQUER
 * cliente pode enviar. Sem um proxy confiável na frente que os sobrescreva,
 * lê-los permite forjar o IP (e burlar rate limit / poluir logs). Por isso:
 *
 * - `TRUST_PROXY=true` (alias legado: `APP_TRUST_PROXY`) → usa os headers.
 * - Caso contrário (default) → usa o IP do socket (`server.requestIP()` no Bun).
 */

export interface ClientIPOptions {
  /** Confiar em headers de proxy (XFF etc.). */
  trustProxy: boolean
  /** IP do socket (ex.: `server.requestIP(request)?.address`). */
  socketAddress?: string | null | undefined
}

const TRUE_VALUES = new Set(['true', '1', 'yes', 'on'])

/** Lê TRUST_PROXY (ou APP_TRUST_PROXY). Default: false. */
export function isTrustProxyEnabled(env: Record<string, string | undefined> = process.env): boolean {
  const raw = env.TRUST_PROXY ?? env.APP_TRUST_PROXY
  return raw !== undefined && TRUE_VALUES.has(raw.trim().toLowerCase())
}

export function resolveClientIP(request: Request, opts: ClientIPOptions): string {
  if (opts.trustProxy) {
    const xff = request.headers.get('x-forwarded-for')
    if (xff) {
      const first = xff.split(',')[0]?.trim()
      if (first) return first
    }
    const realIP = request.headers.get('x-real-ip')?.trim()
    if (realIP) return realIP
    const cfIP = request.headers.get('cf-connecting-ip')?.trim()
    if (cfIP) return cfIP
  }
  return opts.socketAddress || '127.0.0.1'
}
