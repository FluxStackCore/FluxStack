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
 *
 * 8. Parte pessoal (`personal()`, framework/personal.tsx): o render da página só deixa o lugar dela e anota o que
 *    falta (`parts`). Quem a monta é `renderParts`, enxergando quem pediu, e o que ele devolve só tem dois destinos,
 *    os dois `private, no-store` e fora do cache: o fim do HTML daquele visitante (`servePersonal`) e o pedido das
 *    partes (`serveParts`). Página guardada que tem parte não sai `public` nem vira 304. Quais partes montar, e com
 *    que props, vem sempre da cópia do servidor, nunca do pedido.
 */
import { AsyncLocalStorage } from 'node:async_hooks'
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
import { PageCacheRegistry, pathOf, type Produced } from './revalidate'
import { currentScope, newScope, runInScope, type CacheScope, type PagePart } from './scope'
import { takeReady } from '../../../server/http/ready-body'
import { newCsrfCookie } from '../../../utils/csrf-cookie'
import { untilSent } from '../../../utils/request-scope'
import { serverLog } from '../../../utils/server-log'
import { reportError } from '../../../server/monitoring/errors'
import { NEARBY_HEADER, WHOLE_HEADER } from '../../../utils/rsc-action'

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
  /** Headers extras repassados ao handler (o IP de quem pediu). */
  handlerHeaders?: Record<string, string>
  /** Ninguém está esperando (build, remontagem): HTML completo de uma vez, que se lê sem JavaScript. */
  whole?: boolean
  /** Página montada para cada pessoa (`cache = false`): o cache nem é consultado. */
  personal?: boolean
  /** Página com `cache = {...}` declarado: a cópia serve também a quem tem login, `Authorization` ou query. */
  shared?: boolean
  /**
   * Monta as partes pessoais enxergando quem pediu. `embed`: em `<script>`, para o fim do HTML; senão, o payload puro.
   * Sem isto (entry.rsc.tsx de um projeto antigo), o lugar de cada parte fica com o `fallback`.
   */
  renderParts?: (
    request: Request,
    parts: PagePart[],
    embed: boolean,
  ) => ReadableStream<Uint8Array> | Promise<ReadableStream<Uint8Array>>
  /** O pedido é só das partes pessoais da página; o endereço é o do `.rsc` dela. */
  onlyParts?: boolean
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
  return sendDynamic(request, response, response.body && (await takeReady(response.body)))
}

type ReadyBody = Awaited<ReturnType<typeof takeReady>>

function sendDynamic(request: Request, response: Response, body: ReadyBody | null): Response {
  const result = toPrivateResponse(
    body ? new Response(body instanceof ReadableStream ? untilSent(body) : body, response) : response,
  )
  if (body && 'byteLength' in body) result.headers.set('Content-Length', String(body.byteLength))
  const cookie = pageCookie(request)
  if (cookie) result.headers.append('Set-Cookie', cookie)
  return result
}

const TRAILER = new TextEncoder().encode('</body></html>')
const RSC_CONTENT_TYPE = 'text/x-component;charset=utf-8'
const isHtml = (contentType: string | null) => contentType?.startsWith('text/html') === true
const noParts = (): PagePart[] => []

/** Partes pessoais achadas pelo render de uma resposta que não vai para o cache (404, erro, `no-store`). */
const partsFound = new WeakMap<Response, () => PagePart[]>()

/** Roda no escopo do pedido, ou num novo: é nele que o render anota as partes pessoais. */
function withScope<T>(run: (scope: CacheScope) => T): T {
  const scope = currentScope()
  if (scope) return run(scope)
  const own = newScope()
  return runInScope(own, () => run(own))
}

/** O pedido como a parte pessoal o enxerga: o de quem pediu, com o que o servidor acrescenta (IP). */
function asVisitor(request: Request, { handlerHeaders = {} }: ServePageOptions): Request {
  const headers = new Headers(request.headers)
  for (const [name, value] of Object.entries(handlerHeaders)) headers.set(name, value)
  return new Request(request.url, { headers })
}

/** O HTML, sem esperar, e as partes pessoais antes de ele fechar. `find` só é chamada quando o HTML terminou. */
function appendParts(
  html: ReadableStream<Uint8Array>,
  find: () => PagePart[],
  render: (parts: PagePart[]) => ReadableStream<Uint8Array> | Promise<ReadableStream<Uint8Array>>,
): ReadableStream<Uint8Array> {
  const reader = html.getReader()
  let gone = false
  async function* rows(): AsyncGenerator<Uint8Array> {
    let tail: Uint8Array = new Uint8Array()
    for (let next = await reader.read(); !next.done; next = await reader.read()) {
      const bytes = Buffer.concat([tail, next.value])
      const cut = Math.max(0, bytes.length - TRAILER.length)
      tail = bytes.subarray(cut)
      if (cut > 0) yield bytes.subarray(0, cut)
    }
    const closing = Buffer.compare(tail, TRAILER) === 0
    if (!closing) yield tail
    try {
      const parts = find()
      if (parts.length > 0) for await (const row of await render(parts)) yield row
    } catch (error) {
      // A página já saiu inteira. O navegador vê que as partes não vieram e as pede de novo.
      if (!gone) reportError(error, { source: 'page', name: 'parte pessoal' })
    }
    if (closing) yield tail
  }
  const sending = rows()
  const inRequest = AsyncLocalStorage.snapshot()
  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      const { done, value } = await inRequest(() => sending.next())
      if (gone) return
      if (done) controller.close()
      else controller.enqueue(value)
    },
    // Quem pediu foi embora: nada mais é montado para ele.
    async cancel(reason) {
      gone = true
      void sending.return(undefined).catch(() => {})
      await reader.cancel(reason)
    },
  })
}

/**
 * Página igual para todos mais as partes de quem pediu, numa resposta só. Único lugar em que o que foi montado
 * para uma pessoa entra num HTML, e o resultado é sempre `private, no-store`.
 */
async function servePersonal(
  request: Request,
  page: Response,
  find: () => PagePart[],
  opts: ServePageOptions,
): Promise<Response> {
  const { renderParts } = opts
  if (!page.body || !renderParts || !isHtml(page.headers.get('content-type'))) return serveDynamic(request, page)
  const html = await takeReady(page.body)
  const whole = !(html instanceof ReadableStream)
  let result: Response
  // Página pronta e sem parte: sai como está. Passar pelo stream que junta as partes custava caro para não juntar nada.
  if (whole && find().length === 0) result = sendDynamic(request, page, html)
  else {
    const source = whole ? new Blob([html]).stream() : html
    const render = (parts: PagePart[]) => renderParts(asVisitor(request, opts), parts, true)
    result = await serveDynamic(request, new Response(appendParts(source, find, render), page))
  }
  // Um ETag diria que a resposta é a mesma para todos: é por ele que se responde 304 e se guarda a cópia compactada.
  result.headers.delete('etag')
  return result
}

/** Só as partes pessoais, para a navegação sem recarregar: a página guardada já está na tela. */
async function serveParts(request: Request, parts: PagePart[], opts: ServePageOptions): Promise<Response> {
  const body = await opts.renderParts?.(asVisitor(request, opts), parts, false)
  if (!body) return new Response(null, { status: 404, headers: { 'Cache-Control': NO_STORE } })
  return toPrivateResponse(new Response(untilSent(body), { headers: { 'Content-Type': RSC_CONTENT_TYPE } }))
}

/** As partes de uma resposta que não foi guardada: só se sabe quais são quando o render termina. */
async function partsAfter(response: Response, find: () => PagePart[]): Promise<PagePart[]> {
  await response.arrayBuffer().catch(() => {})
  return find()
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
  if (!response) throw new Error('O render da página não devolveu resposta')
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

const tooBig = new Set<string>()

/** Sem isto o site só fica lento: a página que pede `cache` é montada em toda visita. Uma vez por endereço. */
function warnTooBig(key: string, bytes: number, limit: number): void {
  const path = pathOf(key)
  if (tooBig.has(path) || tooBig.size >= 100) return
  tooBig.add(path)
  const mb = (size: number) => (size / 1e6).toFixed(1).replace('.', ',')
  serverLog.warn(
    `[cache] ${path} tem ${mb(bytes)} MB e não é guardada: cada visita a monta de novo. O limite é ` +
      `${mb(limit)} MB (RSC_CACHE_MAX_ENTRY_BYTES). Aumente-o, ou divida a página.`,
  )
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
    const parts = () => [...scope.parts.values()]
    const unstored = (response: Response): Produced => {
      partsFound.set(response, parts)
      return { response }
    }
    const response = await callHandler(anonymous(request), handler, opts)
    const { off, ttl: pageTtl } = parseCacheDirective(response.headers.get('x-rsc-cache'))
    // Página optou por 'off' ou status ≠ 200 (404, 500, redirect...) → resposta
    // dinâmica, status preservado, nada gravado.
    if (off || response.status !== 200 || !response.body) return unstored(toPrivateResponse(response))

    // O Set-Cookie do handler é descartado: quem serve decide se (e como) setar o cookie.
    const tags = parseCacheTags(response.headers.get('x-rsc-cache-tags'))
    const contentType =
      response.headers.get('content-type') || (isRscNav ? 'text/x-component;charset=utf-8' : 'text/html')
    const broadcast = new PageBroadcast(response.body, contentType, () => [...tags, ...scope.tags], parts)
    boardOf(registry).publish(key, broadcast)

    const bytes = await broadcast.done
    const text = scope.storable ? decodeText(bytes) : null
    // Só quem pediu recebe a página com erro; quem esperava junto tenta um render próprio.
    if (text === null)
      return unstored(toPrivateResponse(new Response(bytes, { headers: { 'Content-Type': contentType } })))
    const provisional = !opts.whole && !isRscNav && text.includes(LATE_PART)
    const page: CachedPage = { ...makeCachedPage(text, contentType), tags, ttl: pageTtl, provisional }
    if (scope.parts.size > 0) page.parts = parts()
    const fits = bytes.byteLength <= opts.maxEntryBytes
    if (!fits) warnTooBig(key, bytes.byteLength, opts.maxEntryBytes)
    return {
      page,
      // Com tags e sem `revalidate`: sem prazo (0), só sai por invalidação.
      ttl: pageTtl ?? (tags.length > 0 ? 0 : opts.ttl),
      store: fits,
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
    // A página por pessoa monta as partes junto com ela: não há o que mandar depois.
    if (opts.onlyParts && opts.personal) return serveParts(request, [], opts)
    return withScope(async (scope) => {
      const parts = () => [...scope.parts.values()]
      const response = await callHandler(request, handler, opts)
      if (opts.onlyParts) return serveParts(request, await partsAfter(response, parts), opts)
      return servePersonal(request, response, parts, opts)
    })
  }

  const registry = opts.registry ?? new PageCacheRegistry()
  const { key } = normalizeCacheKey(new URL(request.url).pathname)
  const stored = await registry.read(opts.store, key)
  if (onlyStored && !stored) return nothing()
  if (opts.onlyParts) {
    const page = stored ?? (await producePage(request, handler, { ...opts, registry }))
    const parts = page instanceof Response ? partsAfter(page, partsFound.get(page) ?? noParts) : (page.parts ?? [])
    return serveParts(request, await parts, opts)
  }
  const page = stored ?? (await openPage(request, key, handler, { ...opts, registry }))
  if (page instanceof Response) return servePersonal(request, page, partsFound.get(page) ?? noParts, opts)
  if (page instanceof PageBroadcast) {
    const sending = new Response(page.stream(), { headers: { 'Content-Type': page.contentType } })
    return servePersonal(request, sending, page.parts, opts)
  }
  if (page.parts?.length && isHtml(page.contentType)) {
    const copy = new Response(page.html, { headers: { 'Content-Type': page.contentType } })
    return servePersonal(request, copy, () => page.parts ?? [], opts)
  }
  return serveCachedPage(request, page, {
    ...opts,
    ttl: Math.min(page.ttl ?? opts.ttl, page.dataTtl ?? Infinity),
    // O dado tem prazo: o CDN não serve a cópia vencida por mais tempo do que ela valeu.
    swr: Math.min(opts.swr, page.dataTtl ?? Infinity),
  })
}
