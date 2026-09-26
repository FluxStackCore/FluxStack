/**
 * RSC page serving + cache — lógica pura (sem Vite/Elysia), testável.
 *
 * Regras de segurança (auditoria 2026-09-26, ver .ai-notes/decisions):
 *
 * 1. Cache COMPARTILHADO só para requests públicas (`isRequestCacheable`): sem
 *    `Authorization`, sem cookie de sessão, sem query, sem `no-store`. Requests
 *    autenticadas nunca LEEM nem GRAVAM o cache e saem `private, no-store`.
 *
 * 2. `Set-Cookie` NUNCA sai junto de `Cache-Control: public`. Quando o visitante
 *    ainda não tem o cookie CSRF, servimos o HTML (mesmo cacheado no server) com
 *    `private, no-store` + Set-Cookie; quem já tem o cookie recebe `public`
 *    (CDN-cacheável) SEM Set-Cookie. Assim nenhum cache compartilhado armazena
 *    um cookie de outro usuário, e o client continua nascendo com o token (sem
 *    round-trip para /api/__csrf — que segue existindo como fallback).
 *
 * 3. Toda resposta de página leva `Vary: Cookie, Authorization`.
 *
 * 4. Status ≠ 200 (ex.: 404 de rota inexistente) não é cacheado e o status é
 *    preservado.
 */
import {
  normalizeCacheKey,
  makeCachedPage,
  parseCacheDirective,
  isRequestCacheable,
  type CachedPage,
  type RscCacheStore,
} from './cache'
import { buildCsrfCookie, generateCsrfToken, hasCsrfCookie } from '@core/utils/csrf'

export type RscHandler = (request: Request) => Promise<Response>

export interface ServePageOptions {
  store: RscCacheStore
  cacheEnabled: boolean
  /** TTL padrão (s) no server e s-maxage do CDN. */
  ttl: number
  /** stale-while-revalidate (s). */
  swr: number
  /** max-age do browser (s); 0 = omitido. */
  browserMaxAge: number
  /** Páginas maiores que isso não são armazenadas. */
  maxEntryBytes: number
  /** Nome do cookie de sessão do app. */
  sessionCookie: string
  /** Headers extras repassados ao handler (ex.: x-plugin-hooks-hash). */
  handlerHeaders?: Record<string, string>
  /** Tentativas de render (dev: 2 cobre cold-start). */
  attempts?: number
}

export const PAGE_VARY = 'Cookie, Authorization'
const NO_STORE = 'private, no-store'

function appendVary(headers: Headers): void {
  const current = headers.get('vary')
  if (!current) {
    headers.set('Vary', PAGE_VARY)
    return
  }
  const have = new Set(current.split(',').map((v) => v.trim().toLowerCase()))
  const missing = PAGE_VARY.split(', ').filter((v) => !have.has(v.toLowerCase()))
  if (missing.length) headers.set('Vary', `${current}, ${missing.join(', ')}`)
}

/** Resposta dinâmica (não cacheável por ninguém), preservando status/Set-Cookie do handler. */
export function toPrivateResponse(response: Response): Response {
  const headers = new Headers(response.headers)
  headers.delete('x-rsc-cache')
  headers.set('Cache-Control', NO_STORE)
  appendVary(headers)
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers })
}

/** Serve uma página a partir do valor cacheado (user-agnostic). */
export function serveCachedPage(
  request: Request,
  entry: CachedPage,
  isRscNav: boolean,
  opts: Pick<ServePageOptions, 'swr' | 'browserMaxAge'> & { ttl: number },
): Response {
  const headers = new Headers({
    'Content-Type': entry.contentType,
    ETag: entry.etag,
    Vary: PAGE_VARY,
  })

  // O visitante precisa do cookie CSRF? (só no documento HTML; .rsc é navegação
  // de quem já carregou o documento.) Se sim: private + Set-Cookie, nunca public.
  const needsCsrf = !isRscNav && !hasCsrfCookie(request.headers.get('cookie'))
  if (needsCsrf) {
    headers.set('Cache-Control', NO_STORE)
    const secure = new URL(request.url).protocol === 'https:'
    headers.set('Set-Cookie', buildCsrfCookie(generateCsrfToken(), secure))
    return new Response(entry.html, { status: 200, headers })
  }

  headers.set(
    'Cache-Control',
    `public, s-maxage=${opts.ttl}, stale-while-revalidate=${opts.swr}` +
      (opts.browserMaxAge > 0 ? `, max-age=${opts.browserMaxAge}` : ''),
  )
  if (request.headers.get('if-none-match') === entry.etag) {
    return new Response(null, { status: 304, headers })
  }
  return new Response(entry.html, { status: 200, headers })
}

/**
 * Renderiza (ou serve do cache) uma rota de página.
 * Lança se o handler falhar em todas as tentativas (o plugin faz fallback).
 */
export async function servePage(request: Request, handler: RscHandler, opts: ServePageOptions): Promise<Response> {
  const url = new URL(request.url)
  const cacheable = isRequestCacheable(request, opts)
  const { key, isRscNav } = normalizeCacheKey(url.pathname)

  if (cacheable) {
    const hit = await opts.store.get<CachedPage>(key)
    if (hit) return serveCachedPage(request, hit, isRscNav, opts)
  }

  const attempts = Math.max(1, opts.attempts ?? 1)
  let response: Response | null = null
  for (let i = 0; i < attempts; i++) {
    try {
      const headers = new Headers(request.headers)
      for (const [k, v] of Object.entries(opts.handlerHeaders ?? {})) headers.set(k, v)
      response = await handler(new Request(url.href, { method: request.method, headers }))
      break
    } catch (e) {
      if (i === attempts - 1) throw e
    }
  }
  if (!response) throw new Error('RSC handler returned no response')

  const { off: pageOff, ttl: pageTtl } = parseCacheDirective(response.headers.get('x-rsc-cache'))

  // Não-cacheável (auth/sessão/query), página optou por 'off' ou status ≠ 200
  // (404, 500, redirect...) → resposta dinâmica, status preservado, nada gravado.
  if (!cacheable || pageOff || response.status !== 200) {
    return toPrivateResponse(response)
  }

  // MISS público: materializa o HTML (user-agnostic), grava e serve. O Set-Cookie
  // do handler é descartado — serveCachedPage decide se (e como) setar o cookie.
  const html = await response.text()
  const contentType = response.headers.get('content-type') ||
    (isRscNav ? 'text/x-component;charset=utf-8' : 'text/html')
  const entry = makeCachedPage(html, contentType)
  const ttl = pageTtl && pageTtl > 0 ? pageTtl : opts.ttl
  if (Buffer.byteLength(html, 'utf8') <= opts.maxEntryBytes) {
    await opts.store.set<CachedPage>(key, entry, ttl)
  }
  return serveCachedPage(request, entry, isRscNav, { ...opts, ttl })
}
