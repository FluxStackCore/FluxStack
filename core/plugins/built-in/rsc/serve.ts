/**
 * RSC page serving + cache — lógica pura (sem Vite/Elysia), testável.
 *
 * Regras de segurança:
 *
 * 1. Cache COMPARTILHADO só para requests públicas (`isRequestCacheable`): sem
 *    `Authorization`, sem cookie de sessão, sem query, sem `no-store`. Requests
 *    autenticadas nunca LEEM nem GRAVAM o cache e saem `private, no-store`.
 *
 *    A exceção é a página que declara `export const cache = {...}` (`shared`): a cópia dela
 *    serve a todos, com login, `Authorization` ou query. Vale porque o render que vai para o
 *    cache não recebe cookie, `Authorization` nem a busca de quem pediu (`anonymous`), e a
 *    página só enxerga a requisição com `cache = false`.
 *
 * 2. `Set-Cookie` NUNCA sai junto de `Cache-Control: public`. Quando o visitante
 *    ainda não tem o cookie CSRF, servimos o HTML (mesmo cacheado no server) com
 *    `private` + Set-Cookie; quem já tem o cookie recebe `public`
 *    (CDN-cacheável) SEM Set-Cookie. Assim nenhum cache compartilhado armazena
 *    um cookie de outro usuário, e o client continua nascendo com o token (sem
 *    round-trip para /api/__csrf — que segue existindo como fallback).
 *
 *    A cópia guardada que só ganhou esse cookie, para um anônimo, sai `private, no-cache`:
 *    com `no-store` o navegador recarregaria a página de chegada no "voltar". Com sessão ou
 *    `Authorization`, e em tudo que é montado na hora, continua `private, no-store`.
 *
 * 3. Toda resposta de página leva `Vary: Cookie, Authorization`.
 *
 * 4. Página com `tags` fica guardada sem prazo e sai por `revalidateTag()` /
 *    `revalidatePath()` (ver ./revalidate.ts); as demais seguem o TTL. Vencido o prazo, a cópia
 *    ainda sai por `swr` segundos, com `s-maxage=1`, enquanto é remontada.
 *
 * 5. Status ≠ 200 (ex.: 404 de rota inexistente) não é cacheado e o status é
 *    preservado.
 *
 *    Página com `cache = false` enxerga quem pediu (`currentUser()`) e não passa por nada
 *    daqui: nem leitura, nem gravação, nem render dividido com outro visitante.
 *
 * 6. Sem cópia guardada, a página sai aos poucos, conforme o render avança, e é
 *    guardada no fim (ver ./broadcast.ts). Enquanto não terminou não se sabe se vai
 *    dar certo: a resposta sai `private, no-store`, e render com erro não é guardado.
 *
 * 7. O que saiu aos poucos chega escondido no fim do HTML, e só o JavaScript o põe no
 *    lugar. Essa cópia é provisória: a que fica no cache (e a do build) é montada sem
 *    ninguém esperando, com tudo no lugar (`whole`).
 */
import {
  normalizeCacheKey,
  makeCachedPage,
  parseCacheDirective,
  parseCacheTags,
  hasSessionCookie,
  isRequestCacheable,
  isStale,
  type CachedPage,
  type RscCacheStore,
} from './cache'
import { BroadcastBoard, PageBroadcast } from './broadcast'
import { PageCacheRegistry, type Produced } from './revalidate'
import { currentScope, newScope } from './scope'
import { takeReady } from '@core/server/http/ready-body'
import { newCsrfCookie } from '@core/utils/csrf-cookie'
import { untilSent } from '@core/utils/request-scope'
import { NEARBY_HEADER, WHOLE_HEADER } from '@core/utils/rsc-action'

export type RscHandler = (request: Request) => Promise<Response>

export interface ServePageOptions {
  store: RscCacheStore
  /** Renders em andamento e páginas conhecidas; sem ele, cada chamada é isolada. */
  registry?: PageCacheRegistry
  cacheEnabled: boolean
  /** TTL padrão (s) no server e s-maxage do CDN. */
  ttl: number
  /** Segundos em que a página vencida ainda sai, enquanto é remontada; vai também para o CDN. */
  swr: number
  /** max-age do browser (s); 0 = omitido. */
  browserMaxAge: number
  /** Páginas maiores que isso não são armazenadas. */
  maxEntryBytes: number
  /** Nome do cookie de sessão do app. */
  sessionCookie: string
  /** Headers extras repassados ao handler (ex.: x-plugin-hooks-hash). */
  handlerHeaders?: Record<string, string>
  /** Ninguém está esperando (build, remontagem): HTML completo de uma vez, que se lê sem JavaScript. */
  whole?: boolean
  /** Página montada para cada pessoa (`cache = false`): o cache nem é consultado. */
  personal?: boolean
  /** Página com `cache = {...}` declarado: a cópia serve também a quem tem login, `Authorization` ou query. */
  shared?: boolean
  /** Tentativas de render (dev: 2 cobre cold-start). */
  attempts?: number
}

export const PAGE_VARY = 'Cookie, Authorization'
/** Lugar que o React guarda para uma parte que vem depois, no fim do HTML. */
const LATE_PART = '<template id="B:'
const NO_STORE = 'private, no-store'

/** Páginas sem parte lenta terminam nesse tempo e saem inteiras, com ETag e cacheáveis no CDN. */
const WHOLE_PAGE_WAIT_MS = 10

/** Renders em envio de cada registro. */
const boards = new WeakMap<PageCacheRegistry, BroadcastBoard>()

function boardOf(registry: PageCacheRegistry): BroadcastBoard {
  const board = boards.get(registry) ?? new BroadcastBoard()
  boards.set(registry, board)
  return board
}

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
  headers.set('X-Accel-Buffering', 'no') // nginx na frente não deve juntar os pedaços
  appendVary(headers)
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers })
}

/** Cookie CSRF para quem ainda não tem. Só no documento HTML; `.rsc` é navegação de
 *  quem já carregou um. */
const pageCookie = (request: Request): string | null =>
  new URL(request.url).pathname.endsWith('.rsc') ? null : newCsrfCookie(request)

/** Resposta feita só para este visitante, com o cookie CSRF se faltar. */
export async function serveDynamic(request: Request, response: Response): Promise<Response> {
  const body = response.body && (await takeReady(response.body))
  const result = toPrivateResponse(
    body ? new Response(body instanceof ReadableStream ? untilSent(body) : body, response) : response,
  )
  if (body && 'byteLength' in body) result.headers.set('Content-Length', String(body.byteLength))
  const cookie = pageCookie(request)
  if (cookie) result.headers.append('Set-Cookie', cookie)
  return result
}

/** Página ainda em render: cada pedaço sai assim que fica pronto. */
function serveBroadcast(request: Request, broadcast: PageBroadcast): Promise<Response> {
  return serveDynamic(request, new Response(broadcast.stream(), { headers: { 'Content-Type': broadcast.contentType } }))
}

/** Serve uma página a partir do valor cacheado (user-agnostic). */
export function serveCachedPage(
  request: Request,
  entry: CachedPage,
  opts: Pick<ServePageOptions, 'swr' | 'browserMaxAge' | 'sessionCookie'> & { ttl: number },
): Response {
  const headers = new Headers({
    'Content-Type': entry.contentType,
    ETag: entry.etag,
    Vary: PAGE_VARY,
  })

  // Com Set-Cookie: private, nunca public.
  const cookie = pageCookie(request)
  if (cookie) {
    const { headers: sent } = request
    const known = sent.has('authorization') || hasSessionCookie(sent.get('cookie'), opts.sessionCookie)
    headers.set('Cache-Control', known ? NO_STORE : 'private, no-cache')
    headers.set('Set-Cookie', cookie)
    return new Response(entry.html, { status: 200, headers })
  }

  // A vencida já usou o prazo extra aqui: nem o CDN nem o navegador somam o deles.
  const fresh = !isStale(entry)
  headers.set(
    'Cache-Control',
    `public, s-maxage=${fresh ? opts.ttl : 1}, stale-while-revalidate=${fresh ? opts.swr : 0}` +
      (fresh && opts.browserMaxAge > 0 ? `, max-age=${opts.browserMaxAge}` : ''),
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
      if (opts.whole) headers.set(WHOLE_HEADER, '1')
      response = await handler(new Request(request.url, { method: request.method, headers }))
      break
    } catch (e) {
      if (i === attempts - 1) throw e
    }
  }
  if (!response) throw new Error('RSC handler returned no response')
  return response
}

/** O pedido sem o que é de quem pediu: o que vai para o cache é montado como para um anônimo. */
function anonymous(request: Request): Request {
  const url = new URL(request.url)
  url.search = ''
  const headers = new Headers(request.headers)
  headers.delete('cookie')
  headers.delete('authorization')
  return new Request(url, { method: request.method, headers })
}

/** O cache guarda texto; payload com bytes binários (null) não é guardado. */
function decodeText(bytes: Uint8Array): string | null {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch {
    return null
  }
}

/**
 * Monta uma página pública e guarda no cache (visita sem cópia ou remontagem).
 * Resolve com ela completa; para receber antes, ver `openPage`. `alreadyServed`: o
 * visitante já está recebendo o render de outro e não precisa de um próprio.
 */
export function producePage(
  request: Request,
  handler: RscHandler,
  opts: ServePageOptions,
  alreadyServed = () => false,
): Promise<CachedPage | Response> {
  const { key, isRscNav } = normalizeCacheKey(new URL(request.url).pathname)
  const registry = opts.registry ?? new PageCacheRegistry()

  let started = false

  const render = async (): Promise<Produced> => {
    if (!started && alreadyServed()) return { response: new Response(null) }
    started = true
    // Preenchido até o fim do envio com o que o render usou: tags, prazo e erros.
    const scope = currentScope() ?? newScope()
    const response = await callHandler(anonymous(request), handler, opts)
    const { off, ttl: pageTtl } = parseCacheDirective(response.headers.get('x-rsc-cache'))
    // Página optou por 'off' ou status ≠ 200 (404, 500, redirect...) → resposta
    // dinâmica, status preservado, nada gravado.
    if (off || response.status !== 200 || !response.body) return { response: toPrivateResponse(response) }

    // O Set-Cookie do handler é descartado: quem serve decide se (e como) setar o cookie.
    const tags = parseCacheTags(response.headers.get('x-rsc-cache-tags'))
    const contentType =
      response.headers.get('content-type') || (isRscNav ? 'text/x-component;charset=utf-8' : 'text/html')
    const broadcast = new PageBroadcast(response.body, contentType, () => [...tags, ...scope.tags])
    boardOf(registry).publish(key, broadcast)

    const bytes = await broadcast.done
    const text = scope.storable ? decodeText(bytes) : null
    // Só quem pediu recebe a página com erro; quem esperava junto tenta um render próprio.
    if (text === null)
      return { response: toPrivateResponse(new Response(bytes, { headers: { 'Content-Type': contentType } })) }
    const provisional = !opts.whole && !isRscNav && text.includes(LATE_PART)
    const page: CachedPage = { ...makeCachedPage(text, contentType), tags, ttl: pageTtl, provisional }
    return {
      page,
      // Com tags e sem `revalidate`: sem prazo (0), só sai por invalidação.
      ttl: pageTtl ?? (tags.length > 0 ? 0 : opts.ttl),
      store: bytes.byteLength <= opts.maxEntryBytes,
      swr: opts.swr,
    }
  }

  return registry.produce(opts.store, key, render)
}

/** Página sem cópia guardada: completa se terminar logo, senão em envio. */
async function openPage(
  request: Request,
  key: string,
  handler: RscHandler,
  opts: ServePageOptions & { registry: PageCacheRegistry },
): Promise<CachedPage | Response | PageBroadcast> {
  let served = false
  const whole = producePage(request, handler, opts, () => served)
  whole.catch(() => {}) // pode falhar depois que o visitante já está recebendo o envio
  const accepts = (broadcast: PageBroadcast) => !opts.registry.isInvalidated(key, broadcast.tags())
  const first = await boardOf(opts.registry).next(key, accepts, whole)
  if (!(first instanceof PageBroadcast)) return first

  let timer: ReturnType<typeof setTimeout> | undefined
  const slow = new Promise<true>((resolve) => {
    timer = setTimeout(() => resolve(true), WHOLE_PAGE_WAIT_MS)
  })
  served = (await Promise.race([first.done, slow])) === true
  clearTimeout(timer) // enquanto vivo, segura a página inteira na memória
  return served ? first : whole
}

/**
 * Renderiza (ou serve do cache) uma rota de página.
 * Lança se o handler falhar em todas as tentativas (o plugin faz fallback).
 */
export async function servePage(request: Request, handler: RscHandler, opts: ServePageOptions): Promise<Response> {
  const cacheable = !opts.personal && isRequestCacheable(request, opts)
  // Um link que só apareceu na tela não faz o servidor trabalhar.
  const onlyStored = request.headers.has(NEARBY_HEADER)
  const nothing = () => new Response(null, { status: 204, headers: { 'Cache-Control': NO_STORE } })
  if (onlyStored && !cacheable) return nothing()
  // Página por pessoa, no-store ou cache desligado; sem `cache` declarado, também auth, sessão e query: sempre dinâmica.
  if (!cacheable) {
    return serveDynamic(request, await callHandler(request, handler, opts))
  }

  const registry = opts.registry ?? new PageCacheRegistry()
  const { key } = normalizeCacheKey(new URL(request.url).pathname)
  const stored = await registry.read(opts.store, key)
  if (onlyStored && !stored) return nothing()
  const page = stored ?? (await openPage(request, key, handler, { ...opts, registry }))
  if (page instanceof Response) return serveDynamic(request, page)
  if (page instanceof PageBroadcast) return serveBroadcast(request, page)
  return serveCachedPage(request, page, {
    ...opts,
    ttl: Math.min(page.ttl ?? opts.ttl, page.dataTtl ?? Infinity),
    // O dado tem prazo: o CDN não serve a cópia vencida por mais tempo do que ela valeu.
    swr: Math.min(opts.swr, page.dataTtl ?? Infinity),
  })
}
