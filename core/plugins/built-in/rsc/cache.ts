/**
 * RSC/SSR page cache — contrato + helpers puros (modelo Next.js: Full Route Cache).
 *
 * Mora no CORE (antes ficava em app/server/cache/RscPageCache.ts e o plugin
 * importava @server/*). O storage é injetado pelo app via `setRscCacheDriver()`;
 * sem injeção o plugin usa `MemoryPageStore` (RAM, limitado).
 *
 * O HTML cacheado é USER-AGNOSTIC: nenhum token CSRF ou dado por-usuário vai no
 * corpo (o token vive só no cookie XSRF-TOKEN). Ver `serve.ts` para as regras
 * de Cache-Control / Set-Cookie / Vary.
 */
import { createHash } from 'crypto'
import type { CacheDriver } from '../../../types/cache'
import type { PagePart } from './scope'
import { canonicalPath } from '../../../utils/page-route'

export type { CacheDriver } from '../../../types/cache'

/** O que o cache de página precisa de um driver (qualquer `CacheDriver` serve). */
export type RscCacheStore = Pick<CacheDriver, 'get' | 'set' | 'delete'>

/** Valor armazenado para uma página renderizada. */
export interface CachedPage {
  html: string
  etag: string // strong ETag sobre `html`
  contentType: string
  /** Dados de que a página depende (ver revalidate.ts). */
  tags?: string[] | undefined
  /** Início do render (ms): dado alterado depois disso não está na página. */
  createdAt?: number | undefined
  /** Prazo próprio da página (s), usado também no s-maxage do CDN. */
  ttl?: number | undefined
  /** Menor prazo (s) entre os dados de `cached()` usados: o CDN não pode passar dele. */
  dataTtl?: number | undefined
  /** Gerada no build, ou com partes que só o JavaScript mostra: serve na hora e é remontada em segundo plano. */
  provisional?: boolean | undefined
  /** Quando o prazo vence (ms). Daí até o driver apagar (RSC_CACHE_SWR), sai na hora e é remontada em segundo plano. */
  staleAt?: number | undefined
  /** O que falta nela: as partes que o servidor monta para cada pessoa (framework/personal.tsx). */
  parts?: PagePart[] | undefined
}

/** O prazo da cópia já venceu? */
export const isStale = (page: Pick<CachedPage, 'staleAt'>): boolean =>
  page.staleAt !== undefined && Date.now() >= page.staleAt

/** Namespace das chaves, para não colidir com outros usuários do cache. */
export const PAGE_CACHE_PREFIX = 'rsc:page:'

/** Chave de cache. As variantes `.rsc` e HTML diferem em corpo e content-type,
 *  então a variante faz parte da chave. As formas codificada e decodificada de um
 *  endereço dão a mesma chave. Query strings NÃO são cacheadas. */
export function normalizeCacheKey(pathname: string): { key: string; isRscNav: boolean } {
  const isRscNav = pathname.endsWith('.rsc')
  let path = isRscNav ? pathname.slice(0, -4) : pathname
  if (path.length > 1 && path.endsWith('/')) path = path.slice(0, -1)
  if (path === '') path = '/'
  return { key: `${PAGE_CACHE_PREFIX}${isRscNav ? 'rsc' : 'html'}:${canonicalPath(path) ?? path}`, isRscNav }
}

/** Strong ETag sobre o HTML (user-agnostic). */
export function computeEtag(html: string): string {
  return '"' + createHash('sha256').update(html).digest('hex').slice(0, 32) + '"'
}

/** Monta o valor cacheado a partir de uma página recém-renderizada. */
export function makeCachedPage(html: string, contentType: string): CachedPage {
  return { html, etag: computeEtag(html), contentType }
}

/**
 * Diretiva de cache por-página (header `x-rsc-cache`, override estilo Next):
 * `'off'` → não cacheia; `'ttl:<n>'` → TTL custom; ausente → padrão.
 */
export function parseCacheDirective(directive: string | null | undefined): { off: boolean; ttl?: number } {
  if (directive === 'off') return { off: true }
  if (directive?.startsWith('ttl:')) {
    const n = Number(directive.slice(4))
    if (Number.isFinite(n) && n > 0) return { off: false, ttl: n }
  }
  return { off: false }
}

/** Tags da página (header `x-rsc-cache-tags`, separadas por vírgula e codificadas). */
export function parseCacheTags(header: string | null | undefined): string[] {
  return header ? header.split(',').filter(Boolean).map(decodeURIComponent) : []
}

/** Nome de cookie com cara de sessão/autenticação (além do configurado). */
const SESSION_LIKE_COOKIE = /(^|[_.-])(sess(ion)?|sid|auth|jwt|token|remember)([_.-]|$)|sessid$/i

/** Nomes de cookie conhecidamente anônimos (não impedem cache). */
const ANONYMOUS_COOKIES = new Set(['XSRF-TOKEN'])

/** true se o header Cookie traz um cookie de sessão/autenticação. */
export function hasSessionCookie(cookieHeader: string | null | undefined, sessionCookie: string): boolean {
  if (!cookieHeader) return false
  for (const part of cookieHeader.split(';')) {
    const name = part.split('=')[0]?.trim()
    if (!name || ANONYMOUS_COOKIES.has(name)) continue
    if (name === sessionCookie || SESSION_LIKE_COOKIE.test(name)) return true
  }
  return false
}

/**
 * A request pode ler/gravar o cache COMPARTILHADO de página? Só se for pública:
 * cache ligado, sem query, sem `Authorization`, sem cookie de sessão e sem
 * `Cache-Control: no-store`.
 *
 * `shared`: a página declara `export const cache = {...}`, ou seja, já disse como se renova. O render
 * dela não enxerga quem pediu nem a busca do endereço, então a cópia serve também a quem está logado.
 */
export function isRequestCacheable(
  request: Request,
  opts: { cacheEnabled: boolean; sessionCookie: string; shared?: boolean | undefined },
): boolean {
  if (!opts.cacheEnabled) return false
  if (opts.shared) return !(request.headers.get('cache-control') ?? '').includes('no-store')
  if (new URL(request.url).search !== '') return false
  if (request.headers.has('authorization')) return false
  if (hasSessionCookie(request.headers.get('cookie'), opts.sessionCookie)) return false
  if ((request.headers.get('cache-control') ?? '').includes('no-store')) return false
  return true
}

/**
 * Store padrão (RAM) usado quando o app não injeta um driver. Limitado em número
 * de entradas (FIFO) para não crescer sem teto. TTL em segundos.
 */
export class MemoryPageStore implements RscCacheStore {
  private readonly entries = new Map<string, { value: unknown; expiresAt: number }>()

  constructor(private readonly maxEntries = 500) {}

  async get<T = unknown>(key: string): Promise<T | null> {
    const e = this.entries.get(key)
    if (!e) return null
    if (e.expiresAt !== 0 && Date.now() > e.expiresAt) {
      this.entries.delete(key)
      return null
    }
    return e.value as T
  }

  async delete(key: string): Promise<boolean> {
    return this.entries.delete(key)
  }

  async set<T = unknown>(key: string, value: T, ttlSeconds = 0): Promise<void> {
    this.entries.delete(key)
    if (this.entries.size >= this.maxEntries) {
      const oldest = this.entries.keys().next().value
      if (oldest !== undefined) this.entries.delete(oldest)
    }
    this.entries.set(key, { value, expiresAt: ttlSeconds > 0 ? Date.now() + ttlSeconds * 1000 : 0 })
  }
}
