/**
 * IP do cliente — só confia em headers de proxy quando explicitamente habilitado.
 *
 * `X-Forwarded-For`, `X-Real-IP` e `CF-Connecting-IP` são headers que QUALQUER
 * cliente pode enviar. Sem um proxy confiável na frente que os sobrescreva,
 * lê-los permite forjar o IP (e burlar rate limit / poluir logs). Por isso:
 *
 * - `TRUST_PROXY=true` (alias legado: `APP_TRUST_PROXY`) → há um proxy seu na frente.
 * - `TRUST_PROXY=2` → dois (ex.: Cloudflare e nginx), e assim por diante.
 * - Caso contrário (default) → usa o IP do socket (`server.requestIP()` no Bun).
 */
import { isIP } from 'net'
import { processSingleton } from './process-singleton'
import { serverLog } from './server-log'

export interface ClientIPOptions {
  /** Quantos proxies seus há na frente; `true` = 1, `false` = nenhum. */
  trustProxy: boolean | number
  /** IP do socket (ex.: `server.requestIP(request)?.address`). */
  socketAddress?: string | null | undefined
}

const TRUE_VALUES = new Set(['true', 'yes', 'on'])

/** Quantos proxies confiáveis há na frente, de TRUST_PROXY (ou APP_TRUST_PROXY). Default: 0. */
export function trustedProxyHops(env: Record<string, string | undefined> = process.env): number {
  const raw = (env.TRUST_PROXY ?? env.APP_TRUST_PROXY ?? '').trim().toLowerCase()
  if (/^\d+$/.test(raw)) return Number(raw)
  return TRUE_VALUES.has(raw) ? 1 : 0
}

export const isTrustProxyEnabled = (env?: Record<string, string | undefined>): boolean => trustedProxyHops(env) > 0

/** Só o que é mesmo um IP: o texto do header iria cru para o log e para as chaves de limite. */
function ipFrom(entry: string | null | undefined): string | undefined {
  const value = entry?.trim().replace(/^\[(.+)\](:\d+)?$/, '$1') ?? ''
  const address = /^\d+(\.\d+){3}:\d+$/.test(value) ? value.slice(0, value.indexOf(':')) : value
  return isIP(address) ? address : undefined
}

export function resolveClientIP(request: Request, opts: ClientIPOptions): string {
  const hops = Number(opts.trustProxy)
  if (hops > 0) {
    // Cada proxy acrescenta no fim o IP de quem falou com ele. O que está antes veio do cliente, que
    // escreve o que quiser: conta-se a partir da direita.
    const chain = request.headers.get('x-forwarded-for')?.split(',')
    if (chain) return ipFrom(chain[Math.max(0, chain.length - hops)]) ?? opts.socketAddress ?? '127.0.0.1'
    const ip = ipFrom(request.headers.get('x-real-ip')) ?? ipFrom(request.headers.get('cf-connecting-ip'))
    if (ip) return ip
  }
  if (hops <= 0) warnUnknownProxy(request)
  return opts.socketAddress || '127.0.0.1'
}

const warned = processSingleton('unknown-proxy', () => ({ done: false }))

/** Um proxy que ninguém declarou faz do site inteiro um visitante só: uma vez no log, em produção. */
function warnUnknownProxy(request: Request): void {
  if (warned.done || process.env.NODE_ENV !== 'production' || !request.headers.has('x-forwarded-for')) return
  warned.done = true
  serverLog.warn(
    'Chegou um pedido com X-Forwarded-For, e TRUST_PROXY está desligado. Se há um proxy seu na frente (Caddy, nginx, Cloudflare), defina TRUST_PROXY=true: sem isso todos os visitantes chegam com o IP dele, e o limite que um gasta (login, cadastro, "esqueci a senha") vale para todos. Se não há, ignore: qualquer um pode mandar esse cabeçalho.',
  )
}

/**
 * De quem é o limite: o IPv4 inteiro, ou os primeiros 64 bits do IPv6. Um assinante comum recebe um /64, com mais
 * endereços do que tentativas alguém faria.
 */
export function limitAddress(ip: string): string {
  if (isIP(ip) !== 6) return ip
  const mapped = /^::ffff:(\d+(?:\.\d+){3})$/i.exec(ip)?.[1]
  if (mapped) return mapped
  const [head = '', tail] = (ip.split('%')[0] ?? '').split('::')
  const groups = (text: string | undefined) => (text ? text.split(':') : [])
  const [before, after] = [groups(head), groups(tail)]
  const zeros = tail === undefined ? 0 : 8 - before.length - after.length
  const all = [...before, ...Array<string>(Math.max(0, zeros)).fill('0'), ...after]
  const network = all.slice(0, 4).map((group) => Number.parseInt(group, 16).toString(16))
  // `::1` e um IPv4 escrito em hexadecimal: não há rede para agrupar.
  return network.every((group) => group === '0') ? ip : `${network.join(':')}::/64`
}
