/**
 * FluxStack Auth - Elysia Middleware
 *
 * Middlewares prontos para proteger rotas:
 *
 * ```ts
 * // Rota protegida (requer login)
 * app.use(auth()).get('/me', ({ user }) => user.toJSON())
 *
 * // Rota de guest (requer NÃO estar logado)
 * app.use(guest()).post('/login', loginHandler)
 *
 * // Guard específico
 * app.use(auth('api')).get('/api/data', handler)
 * ```
 */

import { Elysia } from 'elysia'
import type { AuthManager } from './AuthManager'
import type { Authenticatable, CookieOptions, RequestContext } from './contracts'
import { resolveClientIP, isTrustProxyEnabled } from '@core/utils/client-ip'

/** Referência ao AuthManager (setado no boot) */
let authManagerRef: AuthManager | null = null

export function setAuthManagerForMiddleware(manager: AuthManager): void {
  authManagerRef = manager
}

/** Cookie como o Elysia expõe (`Cookie<unknown>`): valor pode vir já parseado. */
interface ElysiaCookieLike {
  value: unknown
  set(config: CookieOptions & { value?: unknown }): unknown
}

/**
 * Subconjunto do contexto do Elysia usado pelo auth. Estrutural de propósito:
 * aceita o `Context` real das rotas e objetos mínimos nos testes.
 */
export interface AuthRequestInput {
  request?: Request
  headers?: Record<string, string | undefined>
  cookie?: Record<string, ElysiaCookieLike | undefined>
  server?: { requestIP(request: Request): { address: string } | null | undefined } | null
}

function cookieValueToString(value: unknown): string {
  if (typeof value === 'string') return value
  if (value === undefined || value === null) return ''
  return typeof value === 'object' ? JSON.stringify(value) : String(value)
}

/**
 * Adapta o cookie jar do Elysia ao contrato `RequestContext['cookie']`
 * (valor sempre string), lendo sob demanda — o jar do Elysia é um Proxy que
 * cria o cookie no primeiro acesso, então não dá para copiar as entradas.
 */
function adaptCookieJar(jar: AuthRequestInput['cookie']): RequestContext['cookie'] {
  if (!jar) return {}
  return new Proxy<RequestContext['cookie']>(
    {},
    {
      get(_target, name) {
        if (typeof name !== 'string') return undefined
        const cookie = jar[name]
        if (!cookie) return undefined
        return {
          get value() {
            return cookieValueToString(cookie.value)
          },
          set: (opts: CookieOptions) => {
            cookie.set(opts)
          },
        }
      },
    },
  )
}

/**
 * Extrai RequestContext do context do Elysia.
 */
function buildRequestContext(ctx: AuthRequestInput): RequestContext {
  const headers: Record<string, string | undefined> = { ...(ctx.headers ?? {}) }

  return {
    headers,
    cookie: adaptCookieJar(ctx.cookie),
    setCookie: (name: string, value: string, options?: CookieOptions) => {
      ctx.cookie?.[name]?.set({ value, ...options })
    },
    removeCookie: (name: string) => {
      ctx.cookie?.[name]?.set({ value: '', maxAge: 0, path: '/' })
    },
    ip: getRequestIP(ctx),
  }
}

/**
 * IP do cliente para rate limit/auditoria. Só lê X-Forwarded-For & cia com
 * TRUST_PROXY=true (proxy confiável na frente); senão usa o IP do socket —
 * headers de proxy são forjáveis por qualquer cliente.
 */
export function getRequestIP(ctx: Pick<AuthRequestInput, 'request' | 'server'>): string {
  const request = ctx.request
  if (!request) return '127.0.0.1'
  let socketAddress: string | undefined
  try {
    socketAddress = ctx.server?.requestIP(request)?.address
  } catch {
    socketAddress = undefined
  }
  return resolveClientIP(request, { trustProxy: isTrustProxyEnabled(), socketAddress })
}

/**
 * Middleware que requer autenticação.
 * Injeta `user` (Authenticatable) no context do Elysia.
 *
 * Retorna 401 se não autenticado.
 */
export function auth(guardName?: string) {
  return (
    new Elysia({ name: `auth-guard${guardName ? `-${guardName}` : ''}` })
      .derive(async (ctx) => {
        if (!authManagerRef) {
          throw new Error('Auth system not initialized. Did you forget to call initAuth()?')
        }

        const requestContext = buildRequestContext(ctx)
        const guard = authManagerRef.freshGuard(guardName, requestContext)

        const user = await guard.user()

        return {
          user: user as Authenticatable | null,
          auth: guard,
        }
      })
      // resolve roda no mesmo ponto do ciclo que o onBeforeHandle (após a validação) e,
      // ao passar pelo 401, entrega `user` já sem null para as rotas.
      .resolve(({ user, status }) => {
        if (!user) {
          return status(401, {
            success: false,
            error: 'Unauthenticated',
            message: 'You must be logged in to access this resource.',
          })
        }
        return { user }
      })
      .as('scoped')
  )
}

/**
 * Middleware que requer NÃO estar autenticado.
 * Útil para rotas de login/register.
 *
 * Retorna 409 se já autenticado.
 */
export function guest(guardName?: string) {
  return new Elysia({ name: `guest-guard${guardName ? `-${guardName}` : ''}` })
    .derive(async (ctx) => {
      if (!authManagerRef) {
        throw new Error('Auth system not initialized. Did you forget to call initAuth()?')
      }

      const requestContext = buildRequestContext(ctx)
      const guard = authManagerRef.freshGuard(guardName, requestContext)

      const user = await guard.user()

      return {
        user: user as Authenticatable | null,
        auth: guard,
      }
    })
    .onBeforeHandle(async (ctx) => {
      if (ctx.user) {
        ctx.set.status = 409
        return {
          success: false,
          error: 'AlreadyAuthenticated',
          message: 'You are already logged in.',
        }
      }
    })
    .as('scoped')
}

/**
 * Middleware que resolve auth opcionalmente (não bloqueia).
 * Útil para rotas que funcionam com ou sem login.
 */
export function authOptional(guardName?: string) {
  return new Elysia({ name: `auth-optional${guardName ? `-${guardName}` : ''}` })
    .derive(async (ctx) => {
      if (!authManagerRef) {
        return { user: null, auth: null }
      }

      const requestContext = buildRequestContext(ctx)
      const guard = authManagerRef.freshGuard(guardName, requestContext)

      const user = await guard.user()

      return {
        user: user as Authenticatable | null,
        auth: guard,
      }
    })
    .as('scoped')
}

export { buildRequestContext }
