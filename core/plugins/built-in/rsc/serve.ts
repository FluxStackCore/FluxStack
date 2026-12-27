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
 * 4. Página com `tags` fica guardada sem prazo e sai por `revalidateTag()` /
 *    `revalidatePath()` (ver ./revalidate.ts); as demais seguem o TTL.
 *
 * 5. Status ≠ 200 (ex.: 404 de rota inexistente) não é cacheado e o status é
 *    preservado.
 */
import {
  normalizeCacheKey,
  makeCachedPage,
  parseCacheDirective,
  parseCacheTags,
  isRequestCacheable,
  type CachedPage,
  type RscCacheStore,
} from './cache'
import { PageCacheRegistry, type Produced } from './revalidate'
import { buildCsrfCookie, generateCsrfToken, hasCsrfCookie } from '@core/utils/csrf'

export type RscHandler = (request: Request) => Promise<Response>

export interface ServePageOptions {
  store: RscCacheStore
  /** Renders em andamento e páginas conhecidas; sem ele, cada chamada é isolada. */
  registry?: PageCacheRegistry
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
  headers.delete('x-rsc-cache-tags')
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

/** Chama o handler, com novas tentativas (dev: cold-start). Lança se todas falharem. */
async function callHandler(request: Request, handler: RscHandler, opts: ServePageOptions): Promise<Response> {
  const attempts = Math.max(1, opts.attempts ?? 1)
  let response: Response | null = null
  for (let i = 0; i < attempts; i++) {
    try {
      const headers = new Headers(request.headers)
      for (const [k, v] of Object.entries(opts.handlerHeaders ?? {})) headers.set(k, v)
      response = await handler(new Request(request.url, { method: request.method, headers }))
      break
    } catch (e) {
      if (i === attempts - 1) throw e
    }
  }
  if (!response) throw new Error('RSC handler returned no response')
  return response
}

/** Monta uma página pública e guarda no cache (visita sem cópia ou remontagem). */
export function producePage(request: Request, handler: RscHandler, opts: ServePageOptions): Promise<CachedPage | Response> {
  const { key, isRscNav } = normalizeCacheKey(new URL(request.url).pathname)

  const render = async (): Promise<Produced> => {
    const response = await callHandler(request, handler, opts)
    const { off, ttl: pageTtl } = parseCacheDirective(response.headers.get('x-rsc-cache'))
    // Página optou por 'off' ou status ≠ 200 (404, 500, redirect...) → resposta
    // dinâmica, status preservado, nada gravado.
    if (off || response.status !== 200) return { response: toPrivateResponse(response) }

    // Materializa o HTML (user-agnostic). O Set-Cookie do handler é descartado:
    // serveCachedPage decide se (e como) setar o cookie.
    const tags = parseCacheTags(response.headers.get('x-rsc-cache-tags'))
    const contentType = response.headers.get('content-type') ||
      (isRscNav ? 'text/x-component;charset=utf-8' : 'text/html')
    const page: CachedPage = { ...makeCachedPage(await response.text(), contentType), tags, ttl: pageTtl }
    return {
      page,
      // Com tags e sem `revalidate`: sem prazo (0), só sai por invalidação.
      ttl: pageTtl ?? (tags.length > 0 ? 0 : opts.ttl),
      store: Buffer.byteLength(page.html, 'utf8') <= opts.maxEntryBytes,
    }
  }

  return (opts.registry ?? new PageCacheRegistry()).produce(opts.store, key, render)
}

/**
 * Renderiza (ou serve do cache) uma rota de página.
 * Lança se o handler falhar em todas as tentativas (o plugin faz fallback).
 */
export async function servePage(request: Request, handler: RscHandler, opts: ServePageOptions): Promise<Response> {
  // Auth, sessão, query, no-store ou cache desligado: sempre dinâmica.
  if (!isRequestCacheable(request, opts)) {
    return toPrivateResponse(await callHandler(request, handler, opts))
  }

  const registry = opts.registry ?? new PageCacheRegistry()
  const { key, isRscNav } = normalizeCacheKey(new URL(request.url).pathname)
  const page = (await registry.read(opts.store, key)) ?? (await producePage(request, handler, { ...opts, registry }))
  if (page instanceof Response) return page
  return serveCachedPage(request, page, isRscNav, { ...opts, ttl: Math.min(page.ttl ?? opts.ttl, page.dataTtl ?? Infinity) })
}
