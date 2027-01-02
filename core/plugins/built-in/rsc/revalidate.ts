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
 * O dado lido com `cached()` (ver ./data.ts) usa as mesmas tags, e a página que o
 * leu herda essas tags sozinha.
 *
 * A cópia é descartada na hora (o `await` garante isso) e as páginas que estavam
 * guardadas são remontadas logo em seguida, em segundo plano: quem entrar depois
 * já recebe a versão nova. Quem entrar DURANTE a remontagem espera esse mesmo
 * render. O navegador de quem já está com a página aberta não é avisado.
 *
 * Página com prazo (`revalidate`) fica guardada por mais RSC_CACHE_SWR segundos depois
 * de vencer: nesse tempo quem entra recebe a cópia na hora, e uma remontagem roda por
 * trás. Invalidar descarta do mesmo jeito, vencida ou não.
 *
 * O servidor também pode ouvir (um Live Component que mostra o dado, por exemplo):
 *
 *   const stop = onRevalidate(['posts'], () => this.load())
 *
 * Várias instâncias: com um driver COMPARTILHADO (ex.: Redis) a invalidação vale
 * para todas, pela marca de tempo gravada por tag. Com o driver em memória, vale
 * só para o processo que chamou. `onRevalidate` só ouve o próprio processo.
 */
import { everyLanguage } from '../../../utils/page-language'
import { describeError } from '../../../utils/describe-error'
import { currentScope as currentRequest, outsideRequests, runInScope as inRequest } from '../../../utils/request-scope'
import { serverLog } from '../../../utils/server-log'
import { outsideAction } from './action-context'
import {
  MemoryPageStore,
  PAGE_CACHE_PREFIX,
  isStale,
  normalizeCacheKey,
  type CachedPage,
  type RscCacheStore,
} from './cache'
import {
  currentScope,
  newScope,
  processSingleton,
  reportRenderError,
  runInScope,
  shorterTtl,
  type CacheScope,
} from './scope'

/** Marca de tempo da última invalidação de cada tag. */
export const TAG_MARK_PREFIX = 'rsc:tag:'
/** O mesmo, por endereço (`revalidatePath`). */
export const PATH_MARK_PREFIX = 'rsc:path:'
/** Dados guardados por `cached()` (ver data.ts). */
export const DATA_CACHE_PREFIX = 'rsc:data:'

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
const DRIVER_DOWN_EVERY_MS = 60_000
/** Prazo (s) do dado sem `tags` nem `revalidate`, se o rscPlugin não informar outro. */
const DEFAULT_TTL = 60

export type Produced =
  /** `swr`: segundos em que a página vencida ainda sai, enquanto é remontada. */
  { page: CachedPage; ttl: number; store: boolean; swr?: number } | { response: Response }

/** O que o render em andamento marca enquanto roda. */
interface FlightTrack {
  tags: Set<string>
  path: boolean
}

interface Flight<T> extends FlightTrack {
  promise: Promise<T>
}

/** O que página e dado guardados têm em comum. */
type Entry = Pick<CachedPage, 'tags' | 'createdAt' | 'dataTtl' | 'staleAt'>
type Computed<E> = { entry: E; ttl: number; store: boolean; swr?: number } | { response: Response }

interface DataEntry extends Entry {
  /** Valor em texto (ver serialize.ts). */
  data: string
  /** Prazo em segundos; 0 = não vence. */
  ttl: number
}

/** Quem pediu para saber de uma invalidação (ver `onRevalidate`). */
interface Listener {
  tags: string[]
  run: () => unknown
  /** Houve invalidação desde a última chamada. */
  due: boolean
  running: boolean
}

export interface DataRequest {
  id: string
  tags: string[]
  revalidate: number | undefined
}

export interface RegistryOptions {
  store: () => RscCacheStore
  /** Monta uma página guardada; sem ele, nada é remontado em segundo plano. */
  rebuild?: (key: string) => Promise<unknown>
  /** Prazo padrão (s) do dado sem `tags` nem `revalidate`. */
  ttl?: number
  /** Em dev, editar o código descarta os dados que ele calculou. */
  dev?: boolean
}

/**
 * Roda o que vai ser guardado para todos (página, `cached()`, `cachedComponent()`) sem nada de quem disparou o
 * cálculo. Não basta esconder a requisição: o render do React de quem pediu também é um contexto, e nele o
 * `cache()` do React devolveria o que essa pessoa já leu; e o app pode ter o seu próprio `AsyncLocalStorage` em
 * volta do pedido. Por isso sai de TODOS os contextos, e só volta ao pedido em si, pelo id nos logs e pelo `after()`.
 * O escopo dele é interno: `rule`, o que o `proxy` pôs na resposta, pode ser de quem pediu, e nada aqui o deve ler.
 */
function forEveryone<T>(run: () => T): T {
  const request = currentRequest()
  const apart = () => outsideAction(run)
  return outsideRequests(() => (request ? inRequest(request, apart) : apart()))
}

/** Endereço da página a partir da chave (`rsc:page:html:/blog` → `/blog`). */
export const pathOf = (key: string) => key.slice(key.indexOf(':', PAGE_CACHE_PREFIX.length) + 1)

export class PageCacheRegistry {
  /** Páginas guardadas por este processo (chave → tags), da mais antiga à mais recente. */
  private readonly tracked = new Map<string, string[]>()
  private readonly flights = new Map<string, Flight<CachedPage | Response>>()
  private readonly dataFlights = new Map<string, Flight<{ entry: DataEntry; stored: boolean }>>()
  private readonly queue = new Set<string>()
  private timer: ReturnType<typeof setTimeout> | null = null
  private running: Promise<void> | null = null
  /** Usado enquanto ninguém liga um driver (scripts, testes). */
  private readonly ownStore = new MemoryPageStore()
  private options: RegistryOptions | null = null
  private lastTime = 0
  private driverDownAt = 0
  private readonly listeners = new Set<Listener>()
  private listenerTimer: ReturnType<typeof setTimeout> | null = null
  private listenersRunning = 0

  /** Ligado pelo rscPlugin. */
  configure(options: RegistryOptions | null): void {
    this.options = options
    if (!options) {
      if (this.timer) clearTimeout(this.timer)
      this.timer = null
      this.queue.clear()
      this.tracked.clear()
    }
  }

  get isDev(): boolean {
    return this.options?.dev ?? false
  }

  private get store(): RscCacheStore {
    return this.options?.store() ?? this.ownStore
  }

  /**
   * Relógio que não repete: guardar e invalidar no mesmo milissegundo têm ordem.
   * Se a hora do sistema for corrigida para trás, acompanha a do sistema.
   */
  private now(): number {
    const time = Date.now()
    const ahead = this.lastTime - time
    return (this.lastTime = ahead >= 0 && ahead < 1000 ? this.lastTime + 1 : time)
  }

  /** Lê o que está guardado; null se não existe ou se foi invalidado depois. */
  private async readFresh<E extends Entry>(store: RscCacheStore, key: string, pathMark?: string): Promise<E | null> {
    const entry = await store.get<E>(key)
    if (!entry) return null
    const markKeys = (entry.tags ?? []).map((tag) => TAG_MARK_PREFIX + tag)
    if (pathMark) markKeys.push(pathMark)
    const marks = await Promise.all(markKeys.map((mark) => store.get<number>(mark)))
    return marks.some((mark) => mark !== null && mark > (entry.createdAt ?? 0)) ? null : entry
  }

  /** O site continua no ar sem o cache, só mais lento. Um aviso por minuto: todo pedido passa por aqui. */
  private warnDriverDown(err: unknown): void {
    if (this.isDriverDown()) return
    this.driverDownAt = Date.now()
    serverLog.error(`[cache] driver indisponível, montando sem cache (um aviso por minuto): ${describeError(err)}`)
  }

  /** Já avisado há pouco. */
  private isDriverDown(): boolean {
    return Date.now() - this.driverDownAt < DRIVER_DOWN_EVERY_MS
  }

  /** Lê a página guardada; null se não existe ou se foi invalidada depois dela. */
  async read(store: RscCacheStore, key: string): Promise<CachedPage | null> {
    let page: CachedPage | null
    try {
      page = await this.readFresh<CachedPage>(store, key, PATH_MARK_PREFIX + pathOf(key))
    } catch (err) {
      this.warnDriverDown(err)
      return null
    }
    // Página gravada antes de um restart (driver em disco/Redis): passa a ser conhecida.
    if (page && !this.tracked.has(key)) this.track(key, page.tags ?? [])
    if (!page) return null
    if (isStale(page)) {
      // Sem quem remonte, a vencida ficaria no ar o prazo extra inteiro.
      if (!this.options?.rebuild) return null
      this.schedule([key])
    } else if (page.provisional) this.schedule([key])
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
      const { result: own } = await this.isolated(render)
      return 'response' in own ? own.response : own.page
    }

    const flight = this.startFlight(this.flights, key, async (track) => {
      const outcome = await this.compute<CachedPage>(
        store,
        key,
        async () => {
          const result = await render()
          return 'response' in result ? result : { ...result, entry: result.page }
        },
        track,
      )
      if (outcome instanceof Response) return outcome
      if (outcome.stored) this.track(key, outcome.entry.tags ?? [])
      if (outcome.stored && outcome.entry.provisional) this.schedule([key])
      return outcome.entry
    })
    return flight.promise
  }

  /**
   * Lê ou calcula um dado (ver `cached()`), uma vez só para chamadas simultâneas,
   * e registra tags e prazo no render que o pediu.
   */
  async data(request: DataRequest, run: () => Promise<string>): Promise<string> {
    const key = DATA_CACHE_PREFIX + request.id
    const scope = currentScope()
    const flight =
      this.dataFlights.get(key) ??
      this.startFlight(this.dataFlights, key, (track) => this.readOrCompute(key, request, run, track))
    try {
      const { entry, stored } = await flight.promise
      if (scope) {
        for (const tag of entry.tags ?? []) scope.tags.add(tag)
        if (!stored) scope.storable = false
        const ttl = shorterTtl(entry.ttl, entry.dataTtl)
        if (ttl) {
          const age = (Date.now() - (entry.createdAt ?? 0)) / 1000
          scope.ttl = shorterTtl(scope.ttl, Math.max(1, Math.floor(ttl - age)))
        }
      }
      return entry.data
    } catch (err) {
      // A página pode tratar o erro e seguir; ainda assim, não deve ser guardada.
      reportRenderError(err)
      throw err
    }
  }

  /** O render em andamento de `key` já ficou velho? (vale para as tags informadas) */
  isInvalidated(key: string, tags: string[]): boolean {
    const flight = this.flights.get(key)
    return flight !== undefined && (flight.path || tags.some((tag) => flight.tags.has(tag)))
  }

  private async readOrCompute(key: string, request: DataRequest, run: () => Promise<string>, track: FlightTrack) {
    const store = this.store
    // Uma parte pessoal montada aqui ficaria presa no dado guardado: `personal()` lança ao ver a marca.
    const compute = () => {
      const scope = currentScope()
      if (scope) scope.data = true
      return run()
    }
    try {
      const entry = await this.readFresh<DataEntry>(store, key)
      if (entry && !entry.tags?.some((tag) => track.tags.has(tag))) return { entry, stored: true }
    } catch (err) {
      this.warnDriverDown(err)
      // Dividido com quem pediu junto. As tags continuam indo para o render de quem chamou.
      const scope = { ...(currentScope() ?? newScope()), data: true }
      const data = await forEveryone(() => runInScope(scope, run))
      return { entry: { data, tags: request.tags, createdAt: Date.now(), ttl: 0 }, stored: false }
    }
    const ttl = request.revalidate ?? (request.tags.length > 0 ? 0 : (this.options?.ttl ?? DEFAULT_TTL))
    const outcome = await this.compute<DataEntry>(
      store,
      key,
      async () => ({ entry: { data: await compute(), tags: request.tags, ttl }, ttl, store: true }),
      track,
    )
    if (outcome instanceof Response) throw new Error('dado não pode ser uma Response')
    return outcome
  }

  private startFlight<T>(
    flights: Map<string, Flight<T>>,
    key: string,
    run: (track: FlightTrack) => Promise<T>,
  ): Flight<T> {
    const track: FlightTrack = { tags: new Set(), path: false }
    // O mesmo objeto vira o Flight: invalidar durante o cálculo marca `tags`/`path` nele.
    const flight: Flight<T> = Object.assign(track, {
      promise: run(track).finally(() => flights.delete(key)),
    })
    flights.set(key, flight)
    return flight
  }

  /** Roda com um escopo próprio e sem ver a requisição de quem chamou, que só fica sabendo dos erros. */
  private async isolated<T>(run: () => Promise<T>): Promise<{ result: T; scope: CacheScope }> {
    const parent = currentScope()
    const scope = newScope()
    const result = await forEveryone(() => runInScope(scope, run)).finally(() => parent?.errors.push(...scope.errors))
    return { result, scope }
  }

  /**
   * Calcula e guarda, somando as tags e o prazo dos dados usados. Se algo for
   * invalidado durante o cálculo, refaz antes de entregar.
   */
  private async compute<E extends Entry>(
    store: RscCacheStore,
    key: string,
    run: () => Promise<Computed<E>>,
    flight: FlightTrack,
  ): Promise<{ entry: E; stored: boolean } | Response> {
    for (let attempt = 1; ; attempt++) {
      flight.tags.clear()
      flight.path = false
      const createdAt = this.now()
      const { result, scope } = await this.isolated(run)
      if ('response' in result) return result.response

      const tags = [...new Set([...(result.entry.tags ?? []), ...scope.tags])]
      const entry: E = { ...result.entry, tags, createdAt }
      if (scope.ttl) entry.dataTtl = scope.ttl
      const changed = () => flight.path || tags.some((tag) => flight.tags.has(tag))

      if (!changed()) {
        if (!result.store || !scope.storable) return { entry, stored: false }
        try {
          const ttl = shorterTtl(result.ttl, scope.ttl) ?? 0
          // Com dado de prazo próprio (`cached()`, `liveState`), a sobra não passa desse prazo.
          const grace = ttl > 0 ? Math.min(result.swr ?? 0, scope.ttl ?? Infinity) : 0
          if (grace > 0) entry.staleAt = Date.now() + ttl * 1000
          await store.set<E>(key, entry, ttl + grace)
        } catch (err) {
          if (!this.isDriverDown()) serverLog.error(`[cache] não foi possível guardar ${key}: ${describeError(err)}`)
          return { entry, stored: false }
        }
        if (!changed()) return { entry, stored: true }
        await store.delete(key)
      }
      // O dado não para de mudar: entrega sem guardar, a próxima visita monta outra.
      if (attempt >= MAX_ATTEMPTS) return { entry, stored: false }
    }
  }

  /** Descarta os dados e as páginas ligados à tag e agenda a remontagem das páginas. */
  async invalidateTag(tag: string): Promise<void> {
    const store = this.store
    for (const flight of [...this.flights.values(), ...this.dataFlights.values()]) flight.tags.add(tag)
    const keys = [...this.tracked].filter(([, tags]) => tags.includes(tag)).map(([key]) => key)
    await store.set(TAG_MARK_PREFIX + tag, this.now(), 0)
    await this.discard(store, keys)
    for (const listener of this.listeners) if (listener.tags.includes(tag)) listener.due = true
    this.armListeners()
  }

  /**
   * Chama `run` depois que uma das tags for invalidada neste processo. Invalidações seguidas viram uma chamada, e
   * a seguinte só começa quando a anterior termina. Devolve a função que para de ouvir.
   */
  listen(tags: string[], run: () => unknown): () => void {
    const listener: Listener = { tags: [...tags], run, due: false, running: false }
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  private armListeners(): void {
    if (this.listenerTimer || ![...this.listeners].some(({ due, running }) => due && !running)) return
    this.listenerTimer = setTimeout(() => {
      this.listenerTimer = null
      for (const listener of this.listeners) if (listener.due && !listener.running) void this.notify(listener)
    }, REBUILD_DELAY_MS)
    this.listenerTimer.unref?.()
  }

  private async notify(listener: Listener): Promise<void> {
    listener.due = false
    listener.running = true
    this.listenersRunning++
    try {
      // Quem ouve não é quem invalidou: roda sem o pedido, a ação e o render dele.
      await outsideRequests(() => outsideAction(() => listener.run()))
    } catch (err) {
      serverLog.error(`[cache] onRevalidate(${listener.tags.join(', ')}) falhou: ${describeError(err)}`)
    } finally {
      listener.running = false
      this.listenersRunning--
      // Invalidado de novo enquanto rodava.
      if (this.listeners.has(listener)) this.armListeners()
    }
  }

  /** Descarta uma página, em todos os idiomas, e agenda a remontagem. */
  async invalidatePath(path: string): Promise<void> {
    const { pathname } = new URL(path, 'http://localhost')
    await Promise.all(everyLanguage(pathname).map((address) => this.invalidateAddress(address)))
  }

  /** O HTML e a navegação `.rsc` de um endereço. */
  private async invalidateAddress(pathname: string): Promise<void> {
    const store = this.store
    const html = normalizeCacheKey(pathname).key
    const both = [html, html.replace(`${PAGE_CACHE_PREFIX}html:`, `${PAGE_CACHE_PREFIX}rsc:`)]
    for (const key of both) {
      const flight = this.flights.get(key)
      if (flight) flight.path = true
    }
    // Vale para as outras instâncias, inclusive para um render em andamento nelas.
    await store.set(PATH_MARK_PREFIX + pathOf(html), this.now(), 0)
    const known: string[] = []
    for (const key of both) {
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
    if (!this.options?.rebuild || keys.length === 0) return
    for (const key of keys) this.queue.add(key)
    this.arm()
  }

  private arm(): void {
    if (this.timer || this.running) return
    this.timer = setTimeout(() => {
      this.timer = null
      this.running = outsideRequests(() => this.drain()).finally(() => {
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
          // Um visitante pode ter montado a página antes de nós. A provisória e a vencida não contam.
          const current = await this.store.get<CachedPage>(key)
          const due = current !== null && (current.provisional || isStale(current))
          if (!due && (await this.read(this.store, key))) continue
          const result = await this.options?.rebuild?.(key)
          // Deixou de existir ou de ser cacheável (404, `cache = false`): a provisória não vale mais.
          if (current && result instanceof Response && result.status < 500) await this.store.delete(key)
        } catch (err) {
          // Invalidada, a cópia velha já saiu; vencida, continua até o prazo extra. A próxima visita tenta de novo.
          serverLog.error(`[RSC] falha ao remontar ${key}: ${err instanceof Error ? err.message : String(err)}`)
        }
      }
    }
    await Promise.all(Array.from({ length: REBUILD_CONCURRENCY }, worker))
  }

  /** Resolve quando não há remontagem pendente (scripts e testes). */
  async idle(): Promise<void> {
    const busy = () =>
      this.timer || this.running || this.queue.size > 0 || this.listenerTimer || this.listenersRunning > 0
    while (busy()) {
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

/** Registro do processo: o mesmo para o Elysia e para o código das páginas (ver scope.ts). */
export const pageCacheRegistry = processSingleton('page-cache', () => new PageCacheRegistry())

/** Descarta os dados e as páginas ligados à tag, e remonta as páginas. */
export function revalidateTag(tag: string): Promise<void> {
  return pageCacheRegistry.invalidateTag(tag)
}

/**
 * Ouve `revalidateTag` no servidor, para quem mostra o dado sem ser página (um Live Component):
 *
 *   private stop = () => {}
 *   protected onMount() {
 *     this.stop = onRevalidate(['pedidos'], () => this.load())
 *     return this.load()
 *   }
 *   protected onDestroy() { this.stop() }
 *
 * `listener` roda até 50 ms depois, uma vez para várias invalidações seguidas e nunca duas vezes ao mesmo tempo.
 * Roda fora de qualquer pedido: não enxerga quem invalidou. Vale só neste processo.
 */
export function onRevalidate(tags: string[], listener: () => unknown): () => void {
  return pageCacheRegistry.listen(tags, listener)
}

/** Descarta e remonta uma página pelo endereço (ex.: `/blog/meu-post`), em todos os idiomas. Dados de `cached()` continuam guardados. */
export function revalidatePath(path: string): Promise<void> {
  return pageCacheRegistry.invalidatePath(path)
}
