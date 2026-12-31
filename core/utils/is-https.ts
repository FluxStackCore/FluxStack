import { isTrustProxyEnabled } from './client-ip'

/** A visita chegou por HTTPS? Atrás de um proxy que faz o TLS, só com TRUST_PROXY: o header, qualquer um escreve. */
export function isHttps(request: Request): boolean {
  if (/^https:/i.test(request.url)) return true
  return isTrustProxyEnabled() && request.headers.get('x-forwarded-proto')?.split(',')[0]?.trim() === 'https'
}
