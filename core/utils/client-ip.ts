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
import { isIP } from 'net'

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

/** Só o que é mesmo um IP: o texto do header iria cru para o log e para as chaves de limite. */
function ipFrom(header: string | null): string | undefined {
  const value =
    header
      ?.split(',')[0]
      ?.trim()
      .replace(/^\[(.+)\](:\d+)?$/, '$1') ?? ''
  const address = /^\d+(\.\d+){3}:\d+$/.test(value) ? value.slice(0, value.indexOf(':')) : value
  return isIP(address) ? address : undefined
}

export function resolveClientIP(request: Request, opts: ClientIPOptions): string {
  if (opts.trustProxy) {
    for (const name of ['x-forwarded-for', 'x-real-ip', 'cf-connecting-ip']) {
      const ip = ipFrom(request.headers.get(name))
      if (ip) return ip
    }
  }
  return opts.socketAddress || '127.0.0.1'
}
