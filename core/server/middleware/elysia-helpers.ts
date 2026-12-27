/**
 * Elysia Middleware Helpers
 * Utilities to simplify middleware creation for FluxStack apps using Elysia
 *
 * Hooks are `scoped`: they run on the routes of whoever calls `.use()`. Elysia's
 * default (`local`) only covers routes declared inside the middleware itself,
 * which would silently leave the app's routes unprotected.
 */

import { Elysia, type AnyElysia, type Context } from 'elysia'
import { resolveClientIP, isTrustProxyEnabled } from '@core/utils/client-ip'

/**
 * Options for a blocking middleware (runs in onBeforeHandle)
 */
export interface MiddlewareOptions {
  /** Unique name for the middleware (required for Elysia) */
  name: string

  /**
   * Handler function that runs before the route handler.
   * Return undefined to continue, or return a response to block execution.
   */
  handler: (context: Context) => unknown

  /**
   * If true, uses derive() instead of onBeforeHandle().
   * Use this when you want to add data to context without blocking.
   */
  nonBlocking?: false
}

/**
 * Options for a non-blocking middleware (runs in derive): the handler returns
 * the object that is merged into the context.
 */
export interface DeriveMiddlewareOptions<TDerived extends Record<string, unknown>> {
  name: string
  handler: (context: Context) => TDerived | Promise<TDerived>
  nonBlocking: true
}

/**
 * Create a simple Elysia middleware plugin
 *
 * @example
 * ```ts
 * const myAuth = createMiddleware({
 *   name: 'myAuth',
 *   handler: ({ headers, set }) => {
 *     const token = headers.authorization
 *     if (!token) {
 *       set.status = 401
 *       return { error: 'Unauthorized' }
 *     }
 *   }
 * })
 *
 * app.use(myAuth)
 * ```
 */
export function createMiddleware<TDerived extends Record<string, unknown>>(
  options: DeriveMiddlewareOptions<TDerived>
): ReturnType<typeof deriveMiddleware<TDerived>>
export function createMiddleware(options: MiddlewareOptions): ReturnType<typeof blockingMiddleware>
export function createMiddleware<TDerived extends Record<string, unknown>>(
  options: MiddlewareOptions | DeriveMiddlewareOptions<TDerived>
) {
  if (options.nonBlocking) {
    return deriveMiddleware(options)
  }
  return blockingMiddleware(options)
}

function deriveMiddleware<TDerived extends Record<string, unknown>>(options: DeriveMiddlewareOptions<TDerived>) {
  return new Elysia({ name: options.name }).derive({ as: 'scoped' }, (ctx) => options.handler(ctx as Context))
}

function blockingMiddleware(options: MiddlewareOptions) {
  return new Elysia({ name: options.name }).onBeforeHandle({ as: 'scoped' }, (ctx) => options.handler(ctx as Context))
}

/**
 * Create a middleware that derives (adds) data to the context without blocking
 *
 * @example
 * ```ts
 * const addTimestamp = createDerive({
 *   name: 'timestamp',
 *   derive: () => ({ timestamp: Date.now() })
 * })
 *
 * app.use(addTimestamp).get('/', ({ timestamp }) => ({ timestamp }))
 * ```
 */
export function createDerive<TDerived extends Record<string, unknown>>(options: {
  name: string
  derive: (context: unknown) => TDerived | Promise<TDerived>
}) {
  return new Elysia({ name: options.name }).derive({ as: 'scoped' }, options.derive)
}

/**
 * Create a guard middleware (blocking middleware that validates conditions)
 *
 * @example
 * ```ts
 * const requireAdmin = createGuard({
 *   name: 'adminGuard',
 *   check: ({ store }) => {
 *     return store.user?.isAdmin === true
 *   },
 *   onFail: (set) => {
 *     set.status = 403
 *     return { error: 'Admin access required' }
 *   }
 * })
 *
 * app.use(requireAdmin).get('/admin', () => 'Admin panel')
 * ```
 */
export function createGuard<TContext = unknown>(options: {
  name: string
  check: (context: TContext) => boolean | Promise<boolean>
  onFail: (set: unknown, context: TContext) => unknown
}) {
  return new Elysia({ name: options.name })
    .onBeforeHandle({ as: 'scoped' }, async (ctx) => {
      const passed = await options.check(ctx as TContext)
      if (!passed) {
        return options.onFail(ctx.set, ctx as TContext)
      }
      return undefined
    })
}

/**
 * Create a rate limiter middleware
 *
 * @example
 * ```ts
 * const apiRateLimit = createRateLimit({
 *   name: 'apiRateLimit',
 *   maxRequests: 100,
 *   windowMs: 60000, // 1 minute
 *   keyGenerator: ({ request }) => request.headers.get('x-api-key') || 'anonymous'
 * })
 * ```
 */
export function createRateLimit(options: {
  name: string
  maxRequests: number
  windowMs: number
  keyGenerator?: (context: unknown) => string
  message?: string
}) {
  const {
    name,
    maxRequests,
    windowMs,
    // IP do socket; headers de proxy só com TRUST_PROXY=true (são forjáveis).
    keyGenerator = ({ request, server }: { request: Request; server?: { requestIP?: (r: Request) => { address?: string } | null } | null }) =>
      resolveClientIP(request, {
        trustProxy: isTrustProxyEnabled(),
        socketAddress: server?.requestIP?.(request)?.address,
      }),
    message = 'Too many requests'
  } = options

  const requests = new Map<string, { count: number; resetTime: number }>()

  // Cleanup old entries periodically (store ref for proper disposal)
  const cleanupInterval = setInterval(() => {
    const now = Date.now()
    for (const [key, data] of requests.entries()) {
      if (now > data.resetTime) {
        requests.delete(key)
      }
    }
  }, Math.max(windowMs, 60000)) // At least every minute

  // Prevent interval from keeping the process alive
  if (cleanupInterval.unref) {
    cleanupInterval.unref()
  }

  return new Elysia({ name })
    .onBeforeHandle({ as: 'scoped' }, (ctx) => {
      const key = keyGenerator(ctx)
      const now = Date.now()
      const entry = requests.get(key)

      if (entry) {
        if (now > entry.resetTime) {
          // Reset window
          requests.set(key, { count: 1, resetTime: now + windowMs })
        } else if (entry.count >= maxRequests) {
          // Rate limit exceeded
          ;(ctx as { set: { status: number } }).set.status = 429
          return {
            success: false,
            error: 'RATE_LIMIT_EXCEEDED',
            message
          }
        } else {
          // Increment count
          entry.count++
        }
      } else {
        // First request
        requests.set(key, { count: 1, resetTime: now + windowMs })
      }
      return undefined
    })
}

/**
 * Create a composable middleware that runs multiple middlewares in sequence
 *
 * @example
 * ```ts
 * const protectedRoute = composeMiddleware({
 *   name: 'protectedRoute',
 *   middlewares: [auth(), requireEmailVerification(), rateLimit()]
 * })
 *
 * app.use(protectedRoute).get('/protected', () => 'Protected content')
 * ```
 */
export function composeMiddleware(options: {
  name: string
  middlewares: AnyElysia[]
}) {
  let composed: AnyElysia = new Elysia({ name: options.name })

  for (const middleware of options.middlewares) {
    composed = composed.use(middleware)
  }

  // Leva os hooks dos middlewares um nível acima: para quem usa o composto.
  return composed.as('scoped')
}

/**
 * Environment-aware configuration helper
 */
export function isDevelopment() {
  return process.env.NODE_ENV === 'development'
}

export function isProduction() {
  return process.env.NODE_ENV === 'production'
}

export function isTest() {
  return process.env.NODE_ENV === 'test'
}