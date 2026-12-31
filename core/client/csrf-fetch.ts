// Põe o token CSRF em todo `fetch` que grava neste site. É o primeiro import de `entry.browser.tsx` e de `main.tsx`:
// uma biblioteca que guarda o `fetch` ao ser importada (Better Auth, ky) já guarda este.
import { CSRF_COOKIE } from '@core/utils/csrf'

/**
 * Não pode usar nada de fora dela: a página do Swagger, que não passa pelo Vite, a recebe como texto, em `/swagger/start.js`.
 * O header é sempre `X-CSRF-Token`; quem mudou `CSRF_HEADER_NAME` é atendido no servidor (core/framework/server.ts).
 */
export function installCsrfFetch(cookieName: string): void {
  const HEADER = 'X-CSRF-Token'
  const original = window.fetch
  let name = cookieName
  let asking: Promise<string> | undefined
  /** O servidor respondeu que não há token: a proteção está desligada, ou sem o plugin. */
  let none = false

  const cookies = () => document.cookie.split('; ')
  const saved = () =>
    cookies()
      .find((cookie) => cookie.startsWith(`${name}=`))
      ?.slice(name.length + 1)

  // Sem o cookie: a primeira gravação do SPA, um cookie apagado ou `CSRF_COOKIE_NAME` mudado, cujo nome sai da resposta.
  const ask = async (): Promise<string> => {
    const response = await original('/api/__csrf').catch(() => null)
    if (!response) return ''
    const { token = '' }: { token?: string } = await response.json().catch(() => ({}))
    none = !token && (response.ok || response.status === 404)
    const cookie = token && cookies().find((item) => item.endsWith(`=${token}`))
    if (cookie) name = cookie.slice(0, -token.length - 1)
    return token
  }
  // Uma pergunta por vez: duas trariam tokens diferentes, e o cookie só guarda um.
  const askOnce = () => {
    asking ??= ask().finally(() => {
      asking = undefined
    })
    return asking
  }

  const isThisSite = (url: string): boolean => {
    try {
      return new URL(url, window.location.href).origin === window.location.origin
    } catch {
      return false // endereço inválido: quem reclama é o fetch
    }
  }

  const withToken = (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const request = input instanceof Request ? input : undefined
    const writes = /^(?:POST|PUT|PATCH|DELETE)$/i.test(init?.method ?? request?.method ?? 'GET')
    if (!writes || !isThisSite(request?.url ?? String(input))) return original(input, init)

    const headers = new Headers(init?.headers ?? request?.headers)
    const send = (token: string) => {
      if (!token) return original(input, init)
      headers.set(HEADER, token)
      return original(input, { ...init, headers })
    }
    if (headers.has(HEADER)) return original(input, init)
    const token = saved()
    // Os envios do Live por SSE e HTTP levam o segredo da conexão, e não precisam do token.
    if (token || none || headers.has('X-Live-Session')) return send(token ?? '')
    return askOnce().then(send)
  }

  window.fetch = Object.assign(withToken, original)
}

if (typeof window !== 'undefined') installCsrfFetch(CSRF_COOKIE)
