// Põe o token CSRF em todo pedido que grava neste site. É o primeiro import do entry.browser: uma biblioteca que
// guarda o `fetch` ao ser importada (Better Auth, ky) já guarda este. O gancho do plugin de CSRF continua valendo
// para o modo SPA e para quem mudou o nome do cookie ou do header.
import { readCsrfToken } from '@core/utils/csrf'

const HEADER = 'X-CSRF-Token'
const original = window.fetch

function isThisSite(url: string): boolean {
  try {
    return new URL(url, window.location.href).origin === window.location.origin
  } catch {
    return false // endereço inválido: quem reclama é o fetch
  }
}

const withToken = (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
  const request = input instanceof Request ? input : undefined
  const writes = /^(?:POST|PUT|PATCH|DELETE)$/i.test(init?.method ?? request?.method ?? 'GET')
  const token = writes && isThisSite(request?.url ?? String(input)) && readCsrfToken()
  if (!token) return original(input, init)
  const headers = new Headers(init?.headers ?? request?.headers)
  if (!headers.has(HEADER)) headers.set(HEADER, token)
  return original(input, { ...init, headers })
}

window.fetch = Object.assign(withToken, original)
