/** O que um cache compartilhado (CDN, nginx) pode fazer com uma resposta. */

const CLOSED = /\b(private|no-store)\b/i
/** Falam só com o CDN, que os põe acima do `Cache-Control` (RFC 9213). */
const FOR_CDN = /^((.+-)?cdn-cache-control|surrogate-control|x-accel-expires)$/

/** O `Cache-Control` já proíbe guardar. */
export const isPrivate = (headers: Headers) => CLOSED.test(headers.get('cache-control') ?? '')

export const hasCdnHeaders = (headers: Headers) => [...headers.keys()].some((name) => FOR_CDN.test(name))

export function dropCdnHeaders(headers: Headers): void {
  for (const name of [...headers.keys()]) if (FOR_CDN.test(name)) headers.delete(name)
}
