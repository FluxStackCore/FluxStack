/**
 * Cache de página por INVALIDAÇÃO (no host).
 *
 * Uma página declara de quais dados depende e fica guardada sem prazo:
 *
 *   export const cache = { tags: ['posts'] }
 *   export const cache = { tags: ({ slug }) => ['posts', `post:${slug}`] }
 *
 * Quando o dado muda, o código do servidor avisa:
 *
 *   import { revalidateTag, revalidatePath } from '@server/cache'
 *   await db.insert(posts).values(novo)
 *   await revalidateTag('posts')
 *
 * A cópia é descartada na hora (o `await` garante isso) e as páginas que estavam
 * guardadas são remontadas logo em seguida, em segundo plano: quem entrar depois
 * já recebe a versão nova. Quem entrar DURANTE a remontagem espera esse mesmo
 * render. O navegador de quem já está com a página aberta não é avisado.
 *
 * Várias instâncias: com um driver COMPARTILHADO (ex.: Redis) a invalidação vale
 * para todas, pela marca de tempo gravada por tag. Com o driver em memória, vale
 * só para o processo que chamou.
 */
import { PAGE_CACHE_PREFIX, normalizeCacheKey, type CachedPage, type RscCacheStore } from './cache'

/** Marca de tempo da última invalidação de cada tag. */
export const TAG_MARK_PREFIX = 'rsc:tag:'

/** Junta invalidações seguidas (ex.: importar 100 posts) numa remontagem só. */
const REBUILD_DELAY_MS = 50
/** Remontagens simultâneas. */
const REBUILD_CONCURRENCY = 2
/** Páginas remontadas na hora por rodada; as demais são montadas na próxima visita. */
const MAX_EAGER_REBUILDS = 200
/** Páginas lembradas por processo (URLs dinâmicas não têm limite). */
const MAX_TRACKED = 10_000
/** Renders seguidos se o dado mudar durante o render. */
const MAX_ATTEMPTS = 3

export type Produced = { page: CachedPage; ttl: number; store: boolean } | { response: Response }

/** O que o render em andamento marca enquanto roda. */
interface FlightTrack {
  tags: Set<string>
  path: boolean
}

interface Flight extends FlightTrack {
  promise: Promise<CachedPage | Response>
}

export class PageCacheRegistry {
  /** Páginas guardadas por este processo (chave → tags), da mais antiga à mais recente. */
  private readonly tracked = new Map<string, string[]>()
  private readonly flights = new Map<string, Flight>()
  private readonly queue = new Set<string>()
  private timer: ReturnType<typeof setTimeout> | null = null
  private running: Promise<void> | null = null
  private getStore: (() => RscCacheStore) | null = null
  private rebuild: ((key: string) => Promise<unknown>) | null = null

  /** Ligado pelo rscPlugin. Sem isso (dev, backend-only), invalidar não faz nada. */
  configure(opts: { store: () => RscCacheStore; rebuild: (key: string) => Promise<unknown> } | null): void {
    this.getStore = opts?.store ?? null
    this.rebuild = opts?.rebuild ?? null
    if (!opts) {
      if (this.timer) clearTimeout(this.timer)
      this.timer = null
      this.queue.clear()
      this.tracked.clear()
    }
  }

  /** Lê a página guardada; null se não existe ou se alguma tag foi invalidada depois dela. */
  async read(store: RscCacheStore, key: string): Promise<CachedPage | null> {
    const page = await store.get<CachedPage>(key)
    if (!page) return null
    for (const tag of page.tags ?? []) {
      const mark = await store.get<number>(TAG_MARK_PREFIX + tag)
      if (mark !== null && mark > (page.createdAt ?? 0)) return null
    }
    // Página gravada antes de um restart (driver em disco/Redis): passa a ser conhecida.
    if (!this.tracked.has(key)) this.track(key, page.tags ?? [])
    return page
  }

  /**
   * Monta a página uma vez só, mesmo com vários pedidos juntos, e guarda.
   * Se ela for invalidada durante o render, monta de novo antes de entregar.
   * Devolve `Response` quando o resultado não é cacheável (404, `cache = false`).
   */
  async produce(store: RscCacheStore, key: string, render: () => Promise<Produced>): Promise<CachedPage | Response> {
    const current = this.flights.get(key)
    if (current) {
      const shared = await current.promise
      // Uma Response não cacheável pertence a quem a pediu.
      if (!(shared instanceof Response)) return shared
      const own = await render()
      return 'response' in own ? own.response : own.page
    }

    const track: FlightTrack = { tags: new Set(), path: false }
    // O mesmo objeto vira o Flight: o render segue marcando `tags`/`path` nele.
    const flight: Flight = Object.assign(track, {
      promise: this.renderAndStore(store, key, render, track).finally(() => this.flights.delete(key)),
    })
    this.flights.set(key, flight)
    return flight.promise
  }

  private async renderAndStore(
    store: RscCacheStore,
    key: string,
    render: () => Promise<Produced>,
    flight: FlightTrack,
  ): Promise<CachedPage | Response> {
    for (let attempt = 1; ; attempt++) {
      flight.tags.clear()
      flight.path = false
      const createdAt = Date.now()
      const result = await render()
      if ('response' in result) return result.response

      const page: CachedPage = { ...result.page, createdAt }
      const changed = () => flight.path || (page.tags ?? []).some((tag) => flight.tags.has(tag))

      if (!changed()) {
        if (!result.store) return page
        await store.set<CachedPage>(key, page, result.ttl)
        if (!changed()) {
          this.track(key, page.tags ?? [])
          return page
        }
        await store.delete(key)
      }
      // O dado não para de mudar: entrega sem guardar, a próxima visita monta outra.
      if (attempt >= MAX_ATTEMPTS) return page
    }
  }

  /** O render em andamento de `key` já ficou velho? (vale para as tags informadas) */
  isInvalidated(key: string, tags: string[]): boolean {
    const flight = this.flights.get(key)
    return flight !== undefined && (flight.path || tags.some((tag) => flight.tags.has(tag)))
  }

  /** Descarta as páginas ligadas à tag e agenda a remontagem. */
  async invalidateTag(tag: string): Promise<void> {
    const store = this.getStore?.()
    if (!store) return
    for (const flight of this.flights.values()) flight.tags.add(tag)
    const keys = [...this.tracked].filter(([, tags]) => tags.includes(tag)).map(([key]) => key)
    await store.set(TAG_MARK_PREFIX + tag, Date.now(), 0)
    await this.discard(store, keys)
  }

  /** Descarta uma página (HTML e navegação `.rsc`) e agenda a remontagem. */
  async invalidatePath(path: string): Promise<void> {
    const store = this.getStore?.()
    if (!store) return
    const pathname = new URL(path, 'http://localhost').pathname
    const html = normalizeCacheKey(pathname).key
    const both = [html, html.replace(`${PAGE_CACHE_PREFIX}html:`, `${PAGE_CACHE_PREFIX}rsc:`)]
    const known: string[] = []
    for (const key of both) {
      const flight = this.flights.get(key)
      if (flight) flight.path = true
      if (this.tracked.has(key) || (await store.get(key)) !== null) known.push(key)
    }
    await this.discard(store, known)
  }

  private async discard(store: RscCacheStore, keys: string[]): Promise<void> {
    await Promise.all(keys.map((key) => store.delete(key)))
    // As usadas mais recentemente primeiro; o excedente é montado na próxima visita.
    this.schedule(keys.reverse().slice(0, MAX_EAGER_REBUILDS))
  }

  /** Monta em segundo plano as páginas que ainda não estiverem guardadas. */
  schedule(keys: string[]): void {
    if (!this.rebuild || keys.length === 0) return
    for (const key of keys) this.queue.add(key)
    this.arm()
  }

  private arm(): void {
    if (this.timer || this.running) return
    this.timer = setTimeout(() => {
      this.timer = null
      this.running = this.drain().finally(() => {
        this.running = null
        if (this.queue.size > 0) this.arm()
      })
    }, REBUILD_DELAY_MS)
    this.timer.unref?.()
  }

  private async drain(): Promise<void> {
    const keys = [...this.queue]
    this.queue.clear()
    const worker = async () => {
      for (let key = keys.shift(); key !== undefined; key = keys.shift()) {
        try {
          const store = this.getStore?.()
          // Um visitante pode ter montado a página antes de nós.
          if (!store || (await this.read(store, key))) continue
          await this.rebuild?.(key)
        } catch (err) {
          // A cópia velha já saiu: a próxima visita tenta de novo.
          console.error(`[RSC] falha ao remontar ${key}: ${err instanceof Error ? err.message : String(err)}`)
        }
      }
    }
    await Promise.all(Array.from({ length: REBUILD_CONCURRENCY }, worker))
  }

  /** Resolve quando não há remontagem pendente (scripts e testes). */
  async idle(): Promise<void> {
    while (this.timer || this.running || this.queue.size > 0) {
      if (this.running) await this.running
      else await new Promise((resolve) => setTimeout(resolve, 10))
    }
  }

  private track(key: string, tags: string[]): void {
    this.tracked.delete(key)
    this.tracked.set(key, tags)
    if (this.tracked.size > MAX_TRACKED) {
      const oldest = this.tracked.keys().next().value
      if (oldest !== undefined) this.tracked.delete(oldest)
    }
  }
}

/** Registro do processo, ligado pelo rscPlugin em produção. */
export const pageCacheRegistry = new PageCacheRegistry()

/** Descarta e remonta as páginas que declararam `cache = { tags: [tag] }`. */
export function revalidateTag(tag: string): Promise<void> {
  return pageCacheRegistry.invalidateTag(tag)
}

/** Descarta e remonta uma página pelo endereço (ex.: `/blog/meu-post`). */
export function revalidatePath(path: string): Promise<void> {
  return pageCacheRegistry.invalidatePath(path)
}
