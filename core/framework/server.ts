import { Elysia, ElysiaCustomStatusResponse, StatusMap, type AnyElysia } from 'elysia'
import type { FluxStackConfig, FluxStackContext } from '../types/index'
import type { FluxStack, PluginContext, PluginUtils, PluginConfigSchema, PluginHook } from '../plugins/types'
import { PluginRegistry, PluginManager } from '@fluxstack/plugin-kit'
import { csrfConfig, fluxStackConfig, pluginsConfig, securityConfig, serverConfig } from '../config/system/index'
import { getEnvironmentInfo } from '../config/index'
import { removedVariableNotices } from '../config/removed-variables'
import { logger, type Logger, flushRequestLog } from '../utils/logger/index'
import { displayStartupBanner, type StartupInfo } from '../utils/logger/startup-banner'
import { liveServer } from '../server/live/index'
import { FluxStackError } from '../utils/errors/index'
import { createTimer, formatBytes, isProduction, isDevelopment } from '../utils/helpers'
import { createHash } from 'crypto'
import { existsSync } from 'fs'
import { createPluginUtils } from '@fluxstack/plugin-kit'
import { buildCorsHeaders, isPreflight } from './cors'
import { resolveClientIP, trustedProxyHops } from '../utils/client-ip'
import { csrfCookieOptions } from '../utils/csrf-cookie'
import { deploySecretWarnings } from '../utils/deploy-secrets'
import { describeError } from '../utils/describe-error'
import { devTools } from '../utils/dev-tools'
import { isHttps } from '../utils/is-https'
import { isLocalVisitor } from '../utils/local-visitor'
import { isPortTaken, type Listening, type ListenOn, type ListenWish } from './listen-on'
import { assertPortFree } from './port'
import { handleProcessLifecycle } from './process-lifecycle'
import { compressApiResponse } from '../server/http/api-compression'
import { keepCookiePrivate } from '../server/http/cookie-cache'
import { applyPolicy, pagePolicy } from '../server/http/csp'
import { applyRule } from '../server/http/rule-headers'
import { cutOnFailure, watchStream } from '../server/http/stream-guard'
import {
  elysiaErrorResponse,
  fileTypeResponse,
  hasOwnResponse,
  responseSchemaError,
  validationResponse,
} from './validation-error'
import { isPageRoute } from '../utils/page-route'
import { currentScope } from '../utils/request-scope'
import { serverLog } from '../utils/server-log'
import { afterTasks } from '../server/after'
import { jobs } from '../server/jobs/index'
import { checkPackages } from '../server/missing-packages'
import { errorsSent, observeRequest, reportError } from '../server/monitoring/index'
import type { Plugin } from '../plugins/index'

/** Plugin que implementa um hook, pronto para chamar. */
interface HookEntry {
  name: string
  plugin: FluxStack.Plugin
  fn: (context: unknown) => unknown
}

/** Define `obj[key]` calculado só no primeiro acesso (depois vira valor comum, gravável). */
function defineLazy<V>(obj: object, key: string, compute: () => V): void {
  Object.defineProperty(obj, key, {
    configurable: true,
    enumerable: true,
    get() {
      const value = compute()
      Object.defineProperty(obj, key, { value, writable: true, configurable: true, enumerable: true })
      return value
    },
    set(value: V) {
      Object.defineProperty(obj, key, { value, writable: true, configurable: true, enumerable: true })
    },
  })
}

function headersToRecord(headers: Headers): Record<string, string> {
  const out: Record<string, string> = {}
  headers.forEach((value, key) => {
    out[key] = value
  })
  return out
}

/** Lê o corpo JSON (clone, para a rota ainda poder ler). Não-JSON ou inválido → undefined. */
async function readJsonBody(request: Request): Promise<unknown> {
  if (request.method === 'GET' || request.method === 'HEAD') return undefined
  if (!request.headers.get('content-type')?.includes('application/json')) return undefined
  try {
    return await request.clone().json()
  } catch {
    return undefined
  }
}

/**
 * Pedidos que nenhum outro site consegue forjar, porque a credencial vai num header que o
 * navegador não envia sozinho: `Authorization: Bearer` (webhooks, apps) e o token da conexão
 * no envio dos Live Components por SSE ou HTTP. Quem confere a credencial é a própria rota.
 */
function isUnforgeable(path: string, request: Request): boolean {
  if (/^bearer /i.test(request.headers.get('authorization') ?? '')) return !request.headers.has('cookie')
  return /^\/api\/live\/(sse\/send|http\/(send|close))$/.test(path) && request.headers.has('x-live-session')
}

/**
 * `context.clientHooks.register(gancho, código)` mandava texto para o navegador rodar com `new Function`, e saiu na
 * 1.27.0. A função continua no contexto para o plugin antigo não quebrar ao ligar: nada é enviado, e o servidor diz
 * qual plugin é. As versões publicadas do plugin de CSRF ainda a chamam, para os frameworks antigos; aqui quem põe o
 * token é core/client/csrf-fetch.ts.
 */
function refuseClientCode(pluginName: () => string | undefined): PluginContext['clientHooks'] {
  const told = new Set<string | undefined>()
  return {
    register: (hookName) => {
      const name = pluginName()
      if ((name === 'csrf-protection' && hookName === 'onEdenInit') || told.has(name)) return
      told.add(name)
      logger.error(
        `${name ? `O plugin '${name}'` : 'Um plugin'} manda código para o navegador como texto (clientHooks.register). ` +
          'Isso saiu na 1.27.0: o código não foi enviado, e o que ele fazia na página parou. Quem mantém o plugin deve ' +
          'publicar esse código como módulo, e o projeto o importa: https://github.com/FluxStackCore/FluxStack/blob/main/LLMD/resources/plugins-external.md#browser-code',
      )
    },
  }
}

/** No terminal do dev, ao lado do pedido recusado. */
const EXPLAINED: Record<string, string> = {
  csrf: 'faltou o token CSRF. No site, use `fetch` ou o `api` de lib/eden-api; fora dele, mande Authorization: Bearer',
}

/** Status que a rota devolveu: numa `Response`, em `status(422, …)` ou em `set.status` (número ou nome). */
function responseStatus(response: unknown, status: number | string | undefined): number {
  if (response instanceof Response) return response.status
  const own = response instanceof ElysiaCustomStatusResponse ? response.code : status
  return typeof own === 'string' ? (StatusMap[own as keyof typeof StatusMap] ?? 200) : own || 200
}

export class FluxStackFramework {
  private app: Elysia
  private context: FluxStackContext
  private pluginRegistry: PluginRegistry
  private pluginManager: PluginManager
  private pluginContext: PluginContext & { listenOn: ListenOn }
  private listenWish: ListenWish = {}
  private readonly listening = Promise.withResolvers<Listening>()
  /** O plugin cujo `setup` está rodando: o contexto é um só para todos, e os plugins guardam coisas nele. */
  private settingUp: string | undefined
  private isStarted: boolean = false
  /** GETs que o próprio servidor faz para responder um HEAD: não vão para o log de pedidos. */
  private headProbes = new WeakSet<Request>()
  /** Plugins que implementam cada hook, na ordem de carga. Recalculado ao registrar plugins. */
  private hookCache = new Map<PluginHook, HookEntry[]>()
  /** Algum plugin declarou `requestBody: true`? (null = recalcular) */
  private bodyNeeded: boolean | null = null

  /** Access typed config from context (config is stored as unknown to avoid circular deps) */
  private get cfg(): import('../config/system/index').FluxStackConfig {
    return this.context.config as import('../config/system/index').FluxStackConfig
  }

  /**
   * Helper to safely parse request.url which might be relative or absolute
   */
  private parseRequestURL(request: Request): URL {
    try {
      // Try parsing as absolute URL first
      return new URL(request.url)
    } catch {
      // If relative, use host from headers or default to localhost
      const host = request.headers.get('host') || 'localhost'
      const protocol = request.headers.get('x-forwarded-proto') || 'http'
      return new URL(request.url, `${protocol}://${host}`)
    }
  }

  /**
   * IP do cliente para logs. Headers de proxy (X-Forwarded-For etc.) só com
   * TRUST_PROXY=true; senão o IP do socket via `server.requestIP()` do Bun.
   */
  private getClientIP(request: Request): string {
    let socketAddress: string | undefined
    try {
      socketAddress = this.app.server?.requestIP(request)?.address
    } catch {
      socketAddress = undefined
    }
    return resolveClientIP(request, { trustProxy: trustedProxyHops(), socketAddress })
  }

  constructor(config?: Partial<FluxStackConfig>) {
    // Load the full configuration
    const fullConfig = config ? { ...fluxStackConfig, ...config } : fluxStackConfig
    const envInfo = getEnvironmentInfo()

    this.context = {
      config: fullConfig,
      isDevelopment: envInfo.isDevelopment,
      isProduction: envInfo.isProduction,
      isTest: envInfo.isTest,
      environment: envInfo.name,
    }

    this.app = new Elysia()
    // Pass the plugins config slice so the registry can enforce the npm plugin
    // whitelist at registration time (including `.use()`), not just discovery.
    this.pluginRegistry = new PluginRegistry({ settings: fullConfig.plugins })

    // Execute onConfigLoad hooks will be called during plugin initialization
    // We defer this until plugins are loaded in initializeAutomaticPlugins()

    // Create plugin utilities
    const pluginUtils: PluginUtils = {
      createTimer,
      formatBytes,
      isProduction,
      isDevelopment,
      getEnvironment: () => envInfo.name,
      createHash: (data: string) => {
        return createHash('sha256').update(data).digest('hex')
      },
      deepMerge: (target: Record<string, unknown>, source: Record<string, unknown>) => {
        const result = { ...target }
        for (const key in source) {
          if (source[key] && typeof source[key] === 'object' && !Array.isArray(source[key])) {
            result[key] = pluginUtils.deepMerge(
              (result[key] as Record<string, unknown>) || {},
              source[key] as Record<string, unknown>,
            )
          } else {
            result[key] = source[key]
          }
        }
        return result
      },
      validateSchema: (data: Record<string, unknown>, schema: PluginConfigSchema) => {
        return createPluginUtils(logger).validateSchema(data, schema)
      },
    }

    // Create plugin-compatible logger
    const pluginLogger: Logger = {
      debug: (message: unknown, ...args: unknown[]) => logger.debug(message, ...args),
      info: (message: unknown, ...args: unknown[]) => logger.info(message, ...args),
      warn: (message: unknown, ...args: unknown[]) => logger.warn(message, ...args),
      error: (message: unknown, ...args: unknown[]) => logger.error(message, ...args),
      child: (_context: Record<string, unknown>) => pluginLogger,
      time: (label: string) => logger.time(label),
      timeEnd: (label: string) => logger.timeEnd(label),
      request: (method: string, path: string, status?: number, duration?: number, ip?: string) =>
        logger.request(method, path, status, duration, ip),
      plugin: (pluginName: string, message: string, meta?: unknown) => logger.plugin(pluginName, message, meta),
      framework: (message: string, meta?: unknown) => logger.framework(message, meta),
    }

    const clientHooks = refuseClientCode(() => this.settingUp)
    this.pluginContext = {
      config: fullConfig,
      logger: pluginLogger,
      app: this.app,
      utils: pluginUtils,
      clientHooks,
      listenOn: (wish) => {
        this.listenWish = { ...this.listenWish, ...wish }
        return this.listening.promise
      },
    }

    // Initialize plugin manager.
    // The plugin-kit's PluginManager requires `settings` (plugin-related
    // config slice) and `clientHooks` to be passed explicitly.
    this.pluginManager = new PluginManager<FluxStackConfig>({
      config: fullConfig,
      settings: fullConfig.plugins,
      logger: pluginLogger,
      clientHooks,
      app: this.app,
    })

    serverLog.info = (message) => logger.info(message)
    serverLog.warn = (message) => logger.warn(message)
    serverLog.error = (message) => logger.error(message)

    this.setupRequestScope()
    this.setupCors()
    this.setupSecurityHeaders()
    this.setupHeadHandler()
    this.setupElysiaHeadBugFilter()
    this.setupHooks()
    if (this.cfg.server.compression && this.cfg.app.env === 'production') this.app.mapResponse(compressApiResponse)
    this.setupErrorHandling()

    logger.debug('FluxStack iniciado', {
      environment: envInfo.name,
      port: fullConfig.server.port,
    })
  }

  private async initializeAutomaticPlugins() {
    try {
      await this.pluginManager.initialize()

      // Sync discovered plugins from PluginManager to main registry
      const discoveredPlugins = this.pluginManager.getRegistry().getAll()
      for (const plugin of discoveredPlugins) {
        if (!this.pluginRegistry.has(plugin.name)) {
          this.pluginRegistry.registerSync(plugin)
        }
      }

      // Refresh load order (falls back to insertion-order on failure)
      this.pluginRegistry.refreshLoadOrder()

      // Execute onConfigLoad hooks for all plugins
      const configLoadContext = {
        config: this.context.config as import('../config/system/index').FluxStackConfig,
        envVars: process.env as Record<string, string | undefined>,
      }

      const loadOrder = this.pluginRegistry.getLoadOrder()
      for (const pluginName of loadOrder) {
        const plugin = this.pluginRegistry.get(pluginName)
        if (plugin?.onConfigLoad) {
          try {
            await plugin.onConfigLoad(configLoadContext)
          } catch (error) {
            logger.error(`O gancho onConfigLoad do plugin '${pluginName}' falhou`, {
              error: error instanceof Error ? error.message : String(error),
            })
          }
        }
      }

      const stats = this.pluginManager.getRegistry().getStats()
      logger.debug('Plugins automáticos carregados', {
        pluginCount: stats.totalPlugins,
        enabledPlugins: stats.enabledPlugins,
        disabledPlugins: stats.disabledPlugins,
      })
    } catch (error) {
      logger.error('Os plugins automáticos não iniciaram', { error })
    }
  }

  /** Por fora de tudo: id, tempo e `after()` valem também para páginas, recusas e erros. */
  private setupRequestScope() {
    const policy = this.context.isProduction ? pagePolicy() : null
    this.app.wrap(((handle: (request: Request) => unknown, request: Request) =>
      // O GET que responde um HEAD já está dentro do pedido.
      this.headProbes.has(request)
        ? handle
        : (received: Request) =>
            observeRequest(
              received,
              () => {
                devTools.current?.began(received, this.showsDetails(received))
                const scope = currentScope()
                // `throw null` e o que mais o Elysia não souber tratar: sem resposta, o pedido ficaria fora do log.
                const broken = (error: unknown) => {
                  reportError(error, { source: 'route' })
                  this.logEarlyResponse(received, this.parseRequestURL(received).pathname, 500)
                  return this.unexpected(received, error)
                }
                // Depois de tudo: o Elysia já juntou à resposta o que o caminho pôs em `set.headers`.
                const finish = (response: unknown) => {
                  if (!(response instanceof Response)) return response
                  const ruled = scope?.rule ? applyRule(response, scope.rule) : response
                  const page = policy ? applyPolicy(ruled, policy) : ruled
                  return keepCookiePrivate(scope ? cutOnFailure(page, scope) : page)
                }
                try {
                  const answer = handle(received)
                  return answer instanceof Promise ? answer.catch(broken).then(finish) : finish(answer)
                } catch (error) {
                  return finish(broken(error))
                }
              },
              (response) => this.logMissed(received, response),
            )) as unknown as Parameters<Elysia['wrap']>[0])

    // Antes da validação e do `auth()`: o que eles recusam não chega ao `onAfterHandle`.
    this.app.onTransform(({ route }) => {
      const scope = currentScope()
      if (scope && route !== '*') scope.route ??= route
    })
  }

  /** O 500 de um erro que ninguém esperava. */
  private unexpected(request: Request, error: unknown): Response {
    const message = error instanceof Error ? error.message : String(error)
    return Response.json(
      {
        success: false,
        error: 'INTERNAL_SERVER_ERROR',
        message: this.showsDetails(request) ? message : 'Aconteceu um erro inesperado',
        requestId: currentScope()?.id,
      },
      { status: 500 },
    )
  }

  /** Mensagem de erro inteira na resposta: só em desenvolvimento, e para quem está nesta máquina. */
  private showsDetails(request: Request): boolean {
    if (!this.context.isDevelopment) return false
    const { headers } = request
    return isLocalVisitor(
      this.app.server?.requestIP(request)?.address,
      headers.get('host'),
      headers.get('x-forwarded-for'),
    )
  }

  private setupCors() {
    const cors = this.cfg.cors

    this.app
      .onRequest(({ request, set }) => {
        // Reflete UM Origin da allowlist + Vary: Origin (ver core/framework/cors.ts).
        const info = {
          origin: request.headers.get('origin'),
          method: request.method,
          requestMethod: request.headers.get('access-control-request-method'),
          requestHeaders: request.headers.get('access-control-request-headers'),
        }
        const corsHeaders = buildCorsHeaders(info, cors)
        for (const [k, v] of Object.entries(corsHeaders)) set.headers[k] = v

        // Preflight: responde aqui (204), antes dos hooks de plugin/rotas.
        if (isPreflight(info)) {
          // (set.headers já tem os headers CORS; o Elysia os mescla na Response)
          return new Response(null, { status: 204 })
        }
        return undefined
      })
      .options('*', ({ set }) => {
        // OPTIONS que não é preflight CORS
        set.status = 204
        return ''
      })
  }

  private setupSecurityHeaders() {
    // Headers de segurança básicos. Em onRequest (não onBeforeHandle) para valer
    // também nas respostas devolvidas cedo por plugins (onBeforeRoute: RSC, Vite
    // proxy, static) — o Elysia mescla `set.headers` nessas respostas.
    // A Content-Security-Policy depende do que a resposta é, e entra no fim (setupRequestScope).
    const { hstsMaxAge, coop, frameOptions } = securityConfig
    const { isProduction } = this.context
    this.app.onRequest(({ request, set }) => {
      set.headers['X-Content-Type-Options'] = 'nosniff'
      if (frameOptions !== 'off') set.headers['X-Frame-Options'] = frameOptions
      if (isProduction && coop !== 'off') set.headers['Cross-Origin-Opener-Policy'] = coop
      if (isProduction && hstsMaxAge > 0 && isHttps(request)) {
        set.headers['Strict-Transport-Security'] = `max-age=${hstsMaxAge}`
      }
      set.headers['X-XSS-Protection'] = '0' // Deprecated, CSP is better
      set.headers['Referrer-Policy'] = 'strict-origin-when-cross-origin'
      const id = currentScope()?.id
      if (id) set.headers['X-Request-Id'] = id
    })
  }

  private setupHeadHandler() {
    // HEAD é um GET sem o corpo: mesmo status e mesmos headers. Quem tira o corpo é o Bun, que assim
    // informa o tamanho (se for conhecido) e cancela o que seria enviado aos poucos.
    this.app.head('*', ({ request, set }) => {
      const probe = new Request(this.parseRequestURL(request), { headers: request.headers })
      this.headProbes.add(probe)
      set.headers = {} // a resposta do GET já traz os headers de todo pedido
      return this.app.handle(probe)
    })
  }

  private setupElysiaHeadBugFilter() {
    // Only filter in development mode to avoid affecting production logs
    if (process.env.NODE_ENV !== 'development') {
      return
    }

    // Store original stderr.write to restore if needed
    const originalStderrWrite = process.stderr.write
    const writeOriginal = originalStderrWrite.bind(process.stderr)

    // Override stderr.write to filter Elysia HEAD bug errors
    process.stderr.write = (
      chunk: string | Uint8Array,
      encoding?: BufferEncoding | ((error?: Error | null) => void),
      callback?: (error?: Error | null) => void,
    ): boolean => {
      const str = chunk.toString()

      // Filter out known Elysia HEAD bug error patterns
      if (
        str.includes("TypeError: undefined is not an object (evaluating '_res.headers.set')") ||
        str.includes('HEAD - / failed') ||
        (str.includes('HEAD - ') && str.includes(' failed'))
      ) {
        // Silently ignore these specific errors
        if (typeof encoding === 'function') {
          encoding() // encoding is actually the callback
        } else if (callback) {
          callback()
        }
        return true
      }

      // Pass through all other stderr output
      if (typeof encoding === 'function') {
        return writeOriginal(chunk, encoding)
      } else {
        return writeOriginal(chunk, encoding, callback)
      }
    }

    // Store reference to restore original behavior if needed
  }

  /** Plugins que implementam `hook`, na ordem de carga (cacheado). */
  private hooksFor(hook: PluginHook): HookEntry[] {
    let entries = this.hookCache.get(hook)
    if (!entries) {
      entries = []
      for (const name of this.pluginRegistry.getLoadOrder()) {
        const plugin = this.pluginRegistry.get(name)
        const fn = plugin?.[hook]
        if (plugin && typeof fn === 'function') {
          entries.push({ name, plugin, fn: fn as (context: unknown) => unknown })
        }
      }
      this.hookCache.set(hook, entries)
    }
    return entries
  }

  /** Chamado quando o conjunto de plugins muda (registro, start). */
  private invalidateHookCache(): void {
    this.hookCache.clear()
    this.bodyNeeded = null
  }

  private needsRequestBody(): boolean {
    if (this.bodyNeeded === null) {
      this.bodyNeeded = this.pluginRegistry.getAll().some((p) => (p as { requestBody?: boolean }).requestBody === true)
    }
    return this.bodyNeeded
  }

  /**
   * Contexto de requisição para os hooks. `headers` e `query` são montados só
   * se algum plugin ler; o corpo vem de `readBody()` (sob demanda, uma vez).
   */
  private createRequestContext(request: Request, url: URL) {
    let bodyPromise: Promise<unknown> | undefined
    const context = {
      request,
      path: url.pathname,
      method: request.method,
      params: {} as Record<string, string>,
      body: undefined as unknown,
      readBody: (): Promise<unknown> => (bodyPromise ??= readJsonBody(request)),
      startTime: Date.now(),
      handled: false,
      response: undefined as Response | undefined,
    } as {
      request: Request
      path: string
      method: string
      headers: Record<string, string>
      query: Record<string, string>
      params: Record<string, string>
      body: unknown
      readBody: () => Promise<unknown>
      startTime: number
      handled: boolean
      response: Response | undefined
      /** Marcado pelo rscPlugin: o envio veio comprovadamente deste site. */
      originVerified?: boolean
    }
    defineLazy(context, 'headers', () => headersToRecord(request.headers))
    defineLazy(context, 'query', () => Object.fromEntries(url.searchParams.entries()))
    return context
  }

  private setupHooks() {
    this.app.onRequest(async ({ request }) => {
      const requestHooks = this.hooksFor('onRequest')
      const validationHooks = this.hooksFor('onRequestValidation')
      const routeHooks = this.hooksFor('onBeforeRoute')
      // Caminho rápido: nenhum plugin quer ver a requisição antes da rota.
      if (requestHooks.length === 0 && validationHooks.length === 0 && routeHooks.length === 0) return undefined

      const requestContext = this.createRequestContext(request, this.parseRequestURL(request))
      if (this.needsRequestBody()) requestContext.body = await requestContext.readBody()

      // onRequest (logging, auth etc.)
      if (requestHooks.length > 0) await this.runHooks(requestHooks, 'onRequest', requestContext)

      // onRequestValidation (validação customizada)
      if (validationHooks.length > 0) {
        const validationContext = Object.assign(Object.create(requestContext) as typeof requestContext, {
          errors: [] as Array<{ field: string; message: string; code: string }>,
          isValid: true,
        })
        // O navegador manda sempre `X-CSRF-Token`; o plugin procura o nome de CSRF_HEADER_NAME.
        const csrfHeader = csrfConfig.headerName.toLowerCase()
        if (csrfHeader !== 'x-csrf-token') {
          defineLazy(validationContext, 'headers', () => {
            const { headers } = requestContext
            return { ...(headers['x-csrf-token'] && { [csrfHeader]: headers['x-csrf-token'] }), ...headers }
          })
        }
        // Uma conferência que quebrou não conferiu nada: recusa.
        if (!(await this.runHooks(validationHooks, 'onRequestValidation', validationContext))) {
          this.logEarlyResponse(request, requestContext.path, 500)
          return Response.json({ success: false, error: 'INTERNAL_SERVER_ERROR' }, { status: 500 })
        }
        // Dispensam o token CSRF (as outras validações continuam valendo):
        // - formulário de Server Action sem JavaScript, cuja origem o rscPlugin já conferiu;
        // - envio dos Live Components por SSE/HTTP, que traz o token secreto da conexão num header.
        const errors =
          requestContext.originVerified || isUnforgeable(requestContext.path, request)
            ? validationContext.errors.filter(({ field }) => field !== 'csrf')
            : validationContext.errors
        if (!validationContext.isValid && errors.length > 0) {
          devTools.current?.note(errors.map(({ field, message }) => EXPLAINED[field] ?? message).join('; '))
          this.logEarlyResponse(request, requestContext.path, 400)
          const [first] = errors
          return Response.json(
            { success: false, error: first?.code || 'INVALID_REQUEST', message: first?.message, errors },
            { status: 400 },
          )
        }
      }

      // onBeforeRoute: plugins podem responder antes do roteamento (RSC, Vite, static)
      if (routeHooks.length > 0) {
        const handledResponse = await this.executePluginBeforeRouteHooks(requestContext, routeHooks)
        if (handledResponse) {
          // Módulos e assets do Vite são dezenas por página: só as páginas e as falhas vão para o log.
          if (isPageRoute(requestContext.path) || handledResponse.status >= 400) {
            this.logEarlyResponse(request, requestContext.path, handledResponse.status)
          }
          return handledResponse
        }
      }
      return undefined
    })

    this.app.onAfterHandle(async ({ request, response, set, path, route }) => {
      const scope = currentScope()
      if (scope) {
        scope.route ??= route // um HEAD já traz a do GET
        scope.logged = true
        watchStream(response, scope, (error) => {
          // Quem pediu já foi embora: o erro é só a consequência.
          if (request.signal.aborted) return
          reportError(error, { source: 'route', name: scope.route, requestId: scope.id })
        })
      }

      // O cookie da rota do plugin CSRF sai com os mesmos atributos do cookie das páginas.
      const csrfCookie = set.cookie?.[csrfConfig.cookieName]
      if (csrfCookie) Object.assign(csrfCookie, csrfCookieOptions(request))

      const duration = this.elapsed()

      const afterRouteHooks = this.hooksFor('onAfterRoute')
      const beforeResponseHooks = this.hooksFor('onBeforeResponse')
      const transformHooks = this.hooksFor('onResponseTransform')
      const responseHooks = this.hooksFor('onResponse')
      const logRequests = this.cfg.server.enableRequestLogging !== false && !this.headProbes.has(request)
      const hasHooks =
        afterRouteHooks.length + beforeResponseHooks.length + transformHooks.length + responseHooks.length > 0

      // Caminho rápido: sem hooks de resposta nem log → nada a fazer.
      if (!hasHooks && !logRequests) return response

      const statusCode = responseStatus(response, set.status)
      let currentResponse = response

      if (hasHooks) {
        const url = this.parseRequestURL(request)
        // `response` aqui é o valor devolvido pela rota (Response ou objeto comum)
        type ResponseHookContext = Omit<ReturnType<FluxStackFramework['createRequestContext']>, 'response'> & {
          response: unknown
          statusCode: number
          duration: number
        }
        const responseContext: ResponseHookContext = Object.assign(this.createRequestContext(request, url), {
          statusCode,
          duration,
          startTime: Date.now() - duration,
        })
        responseContext.response = currentResponse

        if (afterRouteHooks.length > 0) {
          const routeContext = Object.assign(Object.create(responseContext) as typeof responseContext, {
            route: path || url.pathname,
            handler: undefined,
          })
          await this.runHooks(afterRouteHooks, 'onAfterRoute', routeContext)
        }

        if (beforeResponseHooks.length > 0) {
          await this.runHooks(beforeResponseHooks, 'onBeforeResponse', responseContext)
          currentResponse = responseContext.response
        }

        if (transformHooks.length > 0) {
          const transformContext = Object.assign(Object.create(responseContext) as typeof responseContext, {
            response: currentResponse,
            transformed: false,
            originalResponse: currentResponse,
          })
          await this.runHooks(transformHooks, 'onResponseTransform', transformContext)
          if (transformContext.transformed && transformContext.response) {
            currentResponse = transformContext.response
            responseContext.response = currentResponse
          }
        }

        if (logRequests) logger.request(request.method, path, statusCode, duration, this.getClientIP(request))

        if (responseHooks.length > 0) await this.runHooks(responseHooks, 'onResponse', responseContext)
      } else {
        logger.request(request.method, path, statusCode, duration, this.getClientIP(request))
      }

      return currentResponse
    })
  }

  /** Ms desde a chegada do pedido em andamento. */
  private elapsed(): number {
    const start = currentScope()?.startedAt
    return start === undefined ? 0 : Math.round(performance.now() - start)
  }

  /** O 401 do `auth()`: o Elysia responde direto, sem passar por hook nenhum daqui. */
  private logMissed(request: Request, response: unknown): void {
    const scope = currentScope()
    if (scope?.route === undefined || scope.logged || !(response instanceof Response)) return
    this.logEarlyResponse(request, this.parseRequestURL(request).pathname, response.status)
  }

  /** Log do que não passa pelo `onAfterHandle`: páginas, recusas e erros. */
  private logEarlyResponse(request: Request, path: string, status: number): void {
    const scope = currentScope()
    if (scope) scope.logged = true
    if (this.cfg.server.enableRequestLogging === false || this.headProbes.has(request)) return
    logger.request(request.method, path, status, this.elapsed(), this.getClientIP(request))
  }

  private setupErrorHandling() {
    this.app.onError(async ({ error, request, code, set, route }) => {
      // Uma `Response` pronta: sem rota que atenda, o Elysia troca um objeto por nada se houver um gancho `mapResponse`,
      // como o da compactação.
      const answerError = (status: number, body: object) => {
        set.status = status
        return Response.json(body, { status })
      }
      const scope = currentScope()
      if (scope && code !== 'NOT_FOUND') scope.route ??= route
      const url = this.parseRequestURL(request)

      // Let plugins handle errors first (e.g. Vite SPA fallback)
      const errorContext = {
        request,
        path: url.pathname,
        method: request.method,
        error: error instanceof Error ? error : new Error(String(error)),
        handled: false,
        startTime: Date.now(),
      }

      const handledResponse = await this.executePluginErrorHooks(errorContext)
      if (handledResponse) {
        return handledResponse
      }

      // O `code` é o do erro, e um erro do app ou de uma biblioteca pode ter o mesmo texto (`NOT_FOUND`). Os do Elysia têm `status`.
      const fromElysia =
        error instanceof Error &&
        !(error instanceof FluxStackError) &&
        typeof (error as { status?: unknown }).status === 'number'

      // O que a rota devolveu fora do próprio schema é falha dela, não de quem pediu.
      const failure =
        fromElysia && code === 'VALIDATION' && error.type === 'response' ? responseSchemaError(error) : error

      if (fromElysia && code === 'VALIDATION' && failure === error) {
        const answer = validationResponse(error)
        const { on, property = '', summary = '' } = answer
        devTools.current?.note(`${on} ${property}: ${summary}`)
        this.logEarlyResponse(request, url.pathname, error.status)
        return answerError(error.status, answer)
      }

      // O conteúdo do arquivo não é do tipo que o nome dele diz.
      if (fromElysia && code === 'INVALID_FILE_TYPE') {
        this.logEarlyResponse(request, url.pathname, error.status)
        return answerError(error.status, fileTypeResponse(error))
      }

      // Sem isto o Elysia responde em texto puro.
      if (fromElysia && (code === 'PARSE' || code === 'NOT_FOUND')) {
        this.logEarlyResponse(request, url.pathname, error.status)
        return answerError(error.status, elysiaErrorResponse(code, error, request))
      }

      // `throw status(403, ...)`: quem monta a resposta é o Elysia.
      if (error instanceof ElysiaCustomStatusResponse) {
        this.logEarlyResponse(request, url.pathname, responseStatus(error, undefined))
        return
      }

      // For FluxStackErrors, use their status code and message
      if (error instanceof FluxStackError) {
        if (error.statusCode >= 500) reportError(error, { source: 'route' })
        this.logEarlyResponse(request, url.pathname, error.statusCode)
        return answerError(error.statusCode, {
          success: false,
          error: error.code,
          message: error.userMessage || error.message,
          ...(this.showsDetails(request) && { stack: error.stack }),
        })
      }

      // `throw new Response(...)`, e quem lança uma por dentro: a resposta é ela, como no Elysia.
      if (failure instanceof Response) {
        this.logEarlyResponse(request, url.pathname, failure.status)
        return failure
      }

      // Erro do app que sabe a própria resposta.
      if (hasOwnResponse(failure)) {
        const response = failure.toResponse()
        this.logEarlyResponse(request, url.pathname, response.status)
        return response
      }

      reportError(failure, { source: 'route' })

      this.logEarlyResponse(request, url.pathname, 500)
      set.status = 500
      return this.unexpected(request, failure)
    })
  }

  /** Executa os hooks em ordem; erro de um plugin é logado e não interrompe os demais. `false` se algum falhou. */
  private async runHooks(entries: HookEntry[], hookName: PluginHook, context: unknown): Promise<boolean> {
    let ok = true
    for (const { name, plugin, fn } of entries) {
      try {
        await fn(context)
      } catch (error) {
        const err = error instanceof Error ? error : new Error(String(error))
        logger.error(`O gancho ${hookName} do plugin '${name}' falhou`, { error: err.message })
        await this.executePluginErrorHook(name, plugin.version, err)
        ok = false
      }
    }
    return ok
  }

  private async executePluginErrorHook(
    pluginName: string,
    pluginVersion: string | undefined,
    error: Error,
  ): Promise<void> {
    const loadOrder = this.pluginRegistry.getLoadOrder()

    for (const otherPluginName of loadOrder) {
      if (otherPluginName === pluginName) continue // Don't notify the plugin that failed

      const otherPlugin = this.pluginRegistry.get(otherPluginName)
      if (!otherPlugin) continue

      const hookFn = otherPlugin.onPluginError
      if (hookFn && typeof hookFn === 'function') {
        try {
          await hookFn({
            pluginName,
            ...(pluginVersion !== undefined ? { pluginVersion } : {}),
            timestamp: Date.now(),
            error,
          })
        } catch (hookError) {
          logger.error(`O gancho onPluginError do plugin '${otherPluginName}' falhou`, {
            error: hookError instanceof Error ? hookError.message : String(hookError),
          })
        }
      }
    }
  }

  private async executePluginBeforeRouteHooks(
    requestContext: { handled?: boolean | undefined; response?: Response | undefined },
    entries: HookEntry[] = this.hooksFor('onBeforeRoute'),
  ): Promise<Response | null> {
    for (const { name, fn } of entries) {
      try {
        await fn(requestContext)
        if (requestContext.handled && requestContext.response) return requestContext.response
      } catch (error) {
        logger.error(`O gancho onBeforeRoute do plugin '${name}' falhou`, { error: (error as Error).message })
      }
    }
    return null
  }

  private async executePluginErrorHooks(errorContext: {
    handled?: boolean
    error: Error
    request: Request
    [key: string]: unknown
  }): Promise<Response | null> {
    for (const { name: pluginName, fn: onErrorFn } of this.hooksFor('onError')) {
      try {
        await onErrorFn(errorContext)

        if (errorContext.handled) {
          // For Vite plugin, we'll handle the proxy here
          if (pluginName === 'vite' && errorContext.error.constructor.name === 'NotFoundError') {
            return await this.handleViteProxy(errorContext)
          }

          // Os demais plugins não são chamados; a resposta continua a do erro, com o status dele.
          return null
        }
      } catch (error) {
        logger.error(`O gancho onError do plugin '${pluginName}' falhou`, {
          error: (error as Error).message,
        })
      }
    }

    return null
  }

  private async handleViteProxy(errorContext: {
    request: Request
    method?: string
    headers?: Record<string, string>
  }): Promise<Response> {
    const vitePort = this.cfg.client?.port || 5173
    const url = this.parseRequestURL(errorContext.request)

    try {
      const viteUrl = `http://localhost:${vitePort}${url.pathname}${url.search}`

      // Forward request to Vite
      const response = await fetch(viteUrl, {
        ...(errorContext.method !== undefined ? { method: errorContext.method } : {}),
        ...(errorContext.headers !== undefined ? { headers: errorContext.headers } : {}),
      })

      // Return a proper Response object with all headers and status
      const body = await response.arrayBuffer()

      return new Response(body, {
        status: response.status,
        statusText: response.statusText,
        headers: response.headers,
      })
    } catch (viteError) {
      // If Vite fails, return error response
      return new Response(`O Vite ainda não responde na porta ${vitePort}. Erro: ${viteError}`, {
        status: 503,
        headers: { 'Content-Type': 'text/plain' },
      })
    }
  }

  use(plugin: Plugin) {
    try {
      this.pluginRegistry.registerSync(plugin as FluxStack.Plugin)
      this.invalidateHookCache()

      logger.debug(`Plugin '${plugin.name}' registrado`, {
        version: (plugin as FluxStack.Plugin).version,
        dependencies: (plugin as FluxStack.Plugin).dependencies,
      })
      return this
    } catch (error) {
      logger.error(`Não foi possível registrar o plugin '${plugin.name}'`, { error: (error as Error).message })
      throw error
    }
  }

  routes(routeModule: AnyElysia) {
    this.app.use(routeModule)
    return this
  }

  async start(): Promise<void> {
    if (this.isStarted) {
      logger.warn('O servidor já foi iniciado')
      return
    }

    try {
      // Initialize automatic plugins before anything else
      // This was previously fire-and-forget in the constructor, causing a race condition
      // where listen() could be called before plugin discovery finished (issue #75)
      await this.initializeAutomaticPlugins()

      // Validate plugin dependencies before starting
      const plugins = this.pluginRegistry.getPluginsMap()
      for (const [pluginName, plugin] of plugins) {
        if (plugin.dependencies) {
          for (const depName of plugin.dependencies) {
            if (!plugins.has(depName)) {
              throw new Error(`O plugin '${pluginName}' depende de '${depName}', que não foi registrado`)
            }
          }
        }
      }

      // Get load order
      const loadOrder = this.pluginRegistry.getLoadOrder()

      // Call setup hooks for all plugins
      for (const pluginName of this.setupOrder(loadOrder)) {
        const plugin = this.pluginRegistry.get(pluginName)!

        // Call setup hook if it exists and hasn't been called
        if (plugin.setup) {
          if (pluginName === 'vite') await this.stopIfPortTaken()
          this.settingUp = pluginName
          await plugin.setup(this.pluginContext)
        }
      }
      this.settingUp = undefined

      // Call onBeforeServerStart hooks
      for (const pluginName of loadOrder) {
        const plugin = this.pluginRegistry.get(pluginName)!

        if (plugin.onBeforeServerStart) {
          await plugin.onBeforeServerStart(this.pluginContext)
        }
      }

      // Mount plugin routes if they have a plugin property
      for (const pluginName of loadOrder) {
        const plugin = this.pluginRegistry.get(pluginName)!

        const pluginWithRoutes = plugin as FluxStack.Plugin & { plugin?: Elysia }
        if (pluginWithRoutes.plugin) {
          this.app.use(pluginWithRoutes.plugin)
          logger.debug(`Rotas do plugin '${pluginName}' montadas`)
        }
      }

      // Call onServerStart hooks
      for (const pluginName of loadOrder) {
        const plugin = this.pluginRegistry.get(pluginName)!

        if (plugin.onServerStart) {
          await plugin.onServerStart(this.pluginContext)
        }
      }

      // Call onAfterServerStart hooks
      for (const pluginName of loadOrder) {
        const plugin = this.pluginRegistry.get(pluginName)!

        if (plugin.onAfterServerStart) {
          await plugin.onAfterServerStart(this.pluginContext)
        }
      }

      this.isStarted = true
      this.invalidateHookCache() // plugins carregados no start entram no cache de hooks
      logger.debug('Todos os plugins carregados', {
        pluginCount: loadOrder.length,
      })
    } catch (error) {
      logger.error('O servidor não iniciou', { error: (error as Error).message })
      throw error
    }
  }

  /**
   * No dev, o Vite por último: a porta é conferida antes de ligá-lo, e quem diz qual é ela pode ser um plugin, no
   * `setup`. Se algum depende dele, fica a ordem de carga.
   */
  private setupOrder(loadOrder: string[]): string[] {
    const needed = loadOrder.some((name) => this.pluginRegistry.get(name)?.dependencies?.includes('vite'))
    if (!isDevelopment() || needed || !loadOrder.includes('vite')) return loadOrder
    return [...loadOrder.filter((name) => name !== 'vite'), 'vite']
  }

  /** Onde atender: o que um plugin pediu, ou `PORT` e `HOST`. */
  private whereToListen() {
    const { orAnyPort = false, port = this.cfg.server.port, hostname } = this.listenWish
    // Dev: respeita HOST (padrão localhost). Sem hostname o Bun escuta em todas as
    // interfaces e expõe o dev server do Vite na rede. Em produção continua em
    // todas as interfaces, porque Docker/proxy precisam alcançar a porta.
    return { orAnyPort, port, address: hostname ?? (isDevelopment() ? this.cfg.server.host || 'localhost' : undefined) }
  }

  private async stopIfPortTaken(): Promise<void> {
    const { orAnyPort, port, address } = this.whereToListen()
    if (orAnyPort || !address || port === 0) return
    try {
      await assertPortFree(port, address)
    } catch (error) {
      // Com exit: num erro comum, o `bun --watch` fica vivo esperando um arquivo mudar.
      logger.error(error instanceof Error ? error.message : String(error))
      process.exit(1)
    }
  }

  /** `drained`: espera os pedidos em andamento, que ainda podem precisar dos plugins. */
  async stop(drained?: () => Promise<void>): Promise<void> {
    if (!this.isStarted) {
      return
    }

    // Nenhuma tarefa nova; as que estão rodando têm quase todo o prazo do desligamento.
    const jobsDone = jobs.stop(Math.max(0, (this.cfg.server.shutdownTimeoutMs ?? 8000) - 1500))
    await this.runStopHook('onBeforeServerStop')
    await drained?.()
    await Promise.all([afterTasks(), jobsDone])
    await errorsSent()
    await this.runStopHook('onServerStop')

    this.isStarted = false
    // Logs de requisição são gravados em lote: esvazia antes de encerrar.
    await flushRequestLog()
    logger.framework('Servidor parado')
  }

  /** Na ordem inversa da carga. Um plugin que quebra não impede os outros de fechar o que abriram. */
  private async runStopHook(hook: 'onBeforeServerStop' | 'onServerStop'): Promise<void> {
    for (const name of this.pluginRegistry.getLoadOrder().reverse()) {
      try {
        await this.pluginRegistry.get(name)?.[hook]?.(this.pluginContext)
      } catch (error) {
        logger.error(`O gancho ${hook} do plugin '${name}' falhou: ${describeError(error)}`)
      }
    }
  }

  getApp() {
    return this.app
  }

  getContext() {
    return this.context
  }

  getPluginRegistry() {
    return this.pluginRegistry
  }

  async listen(callback?: () => void) {
    // O dev religa a cada mudança: só avisa da primeira vez.
    if (!existsSync(process.env.FLUXSTACK_DEV_MARK ?? '')) {
      for (const notice of removedVariableNotices()) logger.warn(notice)
    }
    for (const warning of deploySecretWarnings()) logger.warn(warning)
    if (this.context.isProduction) checkPackages()

    // Start the framework (load plugins)
    await this.start()

    // Só agora: um plugin pode ter dito onde atender.
    await this.stopIfPortTaken()
    const { orAnyPort, port: wantedPort, address } = this.whereToListen()
    const moved = orAnyPort && (await isPortTaken(wantedPort, address))

    const maxRequestBodySize = this.cfg.server.maxRequestBodyBytes ?? 10_485_760
    this.app.listen(
      {
        port: moved ? 0 : wantedPort,
        maxRequestBodySize,
        idleTimeout: this.cfg.server.idleTimeoutSeconds ?? 120,
        reusePort: this.cfg.server.reusePort ?? false,
        ...(address && { hostname: address }),
      },
      () => {
        // Com a porta 0, a que saiu. Quem monta um endereço com a configuração precisa dela.
        const port = this.app.server?.port ?? wantedPort
        this.cfg.server.port = port
        Object.assign(serverConfig.server, { port }) // a que o app importa é outra cópia
        this.listening.resolve({ port, hostname: address ?? null, moved })

        // Em JSON, uma linha que não é JSON atrapalha quem lê o log.
        const showBanner = this.cfg.server.showBanner !== false && this.cfg.logging.format !== 'json'
        const vitePluginActive = this.pluginRegistry.has('vite')

        // Prepare startup info for banner or callback.
        // `plugins` is sourced from the PluginRegistry (the single source
        // of truth after the plugin-kit migration) — this includes every
        // plugin registered via `.use()`, regardless of whether it
        // bothered to push itself to `globalThis.__fluxstackPlugins`.
        const registeredPlugins = this.pluginRegistry.getAll()
        const startupInfo: StartupInfo = {
          port,
          host: this.cfg.server.host || 'localhost',
          environment: this.context.environment,
          pluginCount: registeredPlugins.length,
          vitePort: this.cfg.client?.port,
          viteEmbedded: vitePluginActive, // Vite is embedded when plugin is active
          swaggerPath: '/swagger', // TODO: Get from swagger plugin config
          liveComponents: liveServer?.registry.getRegisteredComponentNames() ?? [],
          plugins: registeredPlugins.map((p) => ({ name: p.name })),
        }

        // Display banner if enabled
        if (showBanner && devTools.current?.terminal) {
          devTools.current.ready({ port, host: startupInfo.host ?? 'localhost', swagger: pluginsConfig.swaggerEnabled })
        } else if (showBanner) displayStartupBanner(startupInfo)

        jobs.start()

        // Call user callback with startup info
        callback?.()
      },
    )

    handleProcessLifecycle({
      stopAccepting: () => void this.app.server?.stop(),
      stop: (drained) => this.stop(drained),
      pendingRequests: () => this.app.server?.pendingRequests ?? 0,
      timeoutMs: this.cfg.server.shutdownTimeoutMs ?? 8000,
    })
  }
}
