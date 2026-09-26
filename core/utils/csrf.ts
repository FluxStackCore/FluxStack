/**
 * CSRF — gerador do cookie XSRF-TOKEN (double-submit), compartilhado pelo core
 * (plugin RSC) e pelo app (entry.rsc). Mesmo formato do CsrfService do plugin
 * @fluxstack/plugin-csrf-protection (hex de 32 bytes).
 *
 * Usa Web Crypto (`globalThis.crypto`) para funcionar tanto no Bun quanto no
 * ambiente RSC isolado do Vite, sem depender de `node:crypto`.
 */

export const CSRF_COOKIE = 'XSRF-TOKEN'

/** Gera um token CSRF hex. */
export function generateCsrfToken(bytes = 32): string {
  const buf = new Uint8Array(bytes)
  globalThis.crypto.getRandomValues(buf)
  let out = ''
  for (const b of buf) out += b.toString(16).padStart(2, '0')
  return out
}

/** Monta o Set-Cookie do token (NÃO httpOnly — o JS do client precisa ler). */
export function buildCsrfCookie(token: string, secure: boolean): string {
  const parts = [`${CSRF_COOKIE}=${token}`, 'Path=/', 'SameSite=Lax']
  if (secure) parts.push('Secure')
  return parts.join('; ')
}

/** true se o header Cookie já traz o token CSRF. */
export function hasCsrfCookie(cookieHeader: string | null | undefined): boolean {
  if (!cookieHeader) return false
  return cookieHeader.split(';').some((c) => {
    const [name, value] = c.trim().split('=')
    return name === CSRF_COOKIE && !!value
  })
}
