/**
 * O cookie do token CSRF, decidido só aqui: as páginas o criam com `newCsrfCookie`, e o da rota
 * `/api/__csrf` recebe os mesmos atributos. O token vem do plugin csrf-protection, que sabe assinar
 * (CSRF_SIGNED). No build não há plugin nem visitante: o HTML gerado não leva cookie.
 */
import { csrfConfig } from '@config/system/csrf.config'
import { isTrustProxyEnabled } from './client-ip'

interface CsrfTokens {
  generateToken(): string
  isValidFormat(token: string): boolean
}

const pluginTokens = () => (globalThis as { csrfService?: CsrfTokens }).csrfService

const randomToken = () => Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('hex')

function isHttps(request: Request): boolean {
  if (URL.canParse(request.url) && new URL(request.url).protocol === 'https:') return true
  return isTrustProxyEnabled() && request.headers.get('x-forwarded-proto')?.split(',')[0]?.trim() === 'https'
}

/** `Secure` só com HTTPS: sem ele o navegador descartaria o cookie, e nenhum envio passaria. */
export function csrfCookieOptions(request: Request) {
  const { sameSite, path, secure } = csrfConfig
  return { sameSite, path, secure: secure ?? isHttps(request) }
}

/** O visitante já tem um token que o servidor aceita? */
function hasToken(request: Request): boolean {
  const prefix = `${csrfConfig.cookieName}=`
  const token = request.headers
    .get('cookie')
    ?.split(';')
    .map((part) => part.trim())
    .find((part) => part.startsWith(prefix))
    ?.slice(prefix.length)
  return Boolean(token && (pluginTokens()?.isValidFormat(token) ?? true))
}

/** `Set-Cookie` para quem ainda não tem o token; `null` se não precisa. O JavaScript da página o lê. */
export function newCsrfCookie(request: Request): string | null {
  if (!csrfConfig.enabled || hasToken(request)) return null
  const { sameSite, path, secure } = csrfCookieOptions(request)
  const token = pluginTokens()?.generateToken() ?? randomToken()
  return `${csrfConfig.cookieName}=${token}; Path=${path}; SameSite=${sameSite}${secure ? '; Secure' : ''}`
}
