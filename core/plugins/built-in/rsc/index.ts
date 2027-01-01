/**
 * FluxStack RSC Plugin
 *
 * Serve React Server Components pelo proxy interno do FluxStack (Elysia), em vez
 * do middleware próprio do @vitejs/plugin-rsc. Prioridade 860 > vite (800):
 * intercepta rotas de página antes dele. Só age se RSC_ENABLED=true.
 *
 * DEV: chama o handler do ambiente Vite `rsc` via runner (Vite dev server).
 * PROD: importa o handler RSC BUILDADO (app/client/dist/rsc/index.js, default) e
 *   serve os assets buildados (app/client/dist/client/assets). Sem Vite em prod.
 *
 * Em erro responde 500: em dev com a mensagem, em produção sem detalhes. Requer o Vite criado com
 * rsc({serverHandler:false}) — ver vite.config.ts (condicionado a RSC_ENABLED).
 */

import type { FluxStack, PluginContext, RequestContext } from '../../types'
import { FLUXSTACK_VERSION } from '../../../utils/version'
import { isDevelopment } from '../../../utils/helpers'
import { isPageRoute, mayBePage, undisguisedPath } from '../../../utils/page-route'
import { preferredHome } from '../../../utils/page-language'
import { BUILD_HEADER, pageOfParts, REDIRECT_HEADER, VISITOR_IP_HEADER } from '../../../utils/rsc-action'
import { isTrustProxyEnabled, resolveClientIP, trustedProxyHops } from '../../../utils/client-ip'
import { devTools } from '../../../utils/dev-tools'
import { isLocalVisitor } from '../../../utils/local-visitor'
import { getElysiaApp } from '../../host-app'
import { appConfig, clientConfig, pluginsConfig, serverConfig, sessionConfig } from '../../../config/system/index'
import { createAssetServer, type AssetServer } from '../../../server/http/assets'
import { compressResponse, withPlainEtag } from '../../../server/http/compression'
import type { ViteDevServer } from 'vite'
import { dirname, join } from 'path'
import { existsSync } from 'fs'
import { createHash } from 'crypto'
import type { Elysia } from 'elysia'
import { pluginClientHooks } from '../../../server/plugin-client-hooks'
// O contrato do cache de página mora no core; o app injeta o storage via setRscCacheDriver().
import { MemoryPageStore, normalizeCacheKey, PAGE_CACHE_PREFIX, type RscCacheStore } from './cache'
import { claimsAction, isSameOrigin, refuse, serveAction, type ActionGateOptions } from './action-gate'
import { actionKeyId, assertActionKey } from './action-key'
import { hasRoute, ownsPath } from './app-routes'
import { producePage, servePage, type RscHandler, type ServePageOptions } from './serve'
import { pageCacheRegistry } from './revalidate'
import { newScope, runInScope } from './scope'
import { currentScope as currentRequest } from '../../../utils/request-scope'
import { reportError } from '../../../server/monitoring/errors'
import { errorDigest } from '../../../utils/control-flow'
import { robotsTxt, sitemapXml } from './sitemap'
import { createBuildStore, readPrerenderManifest, type PrerenderManifest } from './prerender'

export type { CacheDriver, RscCacheStore, CachedPage } from './cache'
export { revalidateTag, revalidatePath, onRevalidate } from './revalidate'
export { cached, type CachedOptions } from './data'
export { addSitemapPaths } from './sitemap'
export {
  normalizeCacheKey,
  computeEtag,
  makeCachedPage,
  parseCacheDirective,
  isRequestCacheable,
  hasSessionCookie,
  MemoryPageStore,
  PAGE_CACHE_PREFIX,
} from './cache'

/**
 * Hash of the registered plugin client-hooks, computed HERE in the Elysia
 * process where the hooks are actually registered. The RSC entry runs in an
 * isolated Vite environment with a SEPARATE module instance of pluginClientHooks
 * (empty there), so we pass the trusted hash via a request header instead of
 * letting the RSC entry read the singleton. Must match the client's
 * computeHooksHash (sha256 of JSON.stringify(hooks)).
 */
function pluginHooksHash(): string {
  const canonical = JSON.stringify(pluginClientHooks.getHooks())
  return 'sha256-' + createHash('sha256').update(canonical).digest('hex')
}

type Plugin = FluxStack.Plugin

// ── Page cache (SSR/RSC) — storage delegated to the pluggable CacheDriver ────
const pcfg = pluginsConfig as Record<string, unknown>
const CACHE_ENABLED = (pcfg.rscCacheEnabled ?? true) === true && !isDevelopment() // off in dev (HMR)
const CACHE_TTL = Number(pcfg.rscCacheTtl ?? 60) // segundos (server + s-maxage CDN)
const CDN_MAX_AGE = CACHE_TTL
const SWR = Number(pcfg.rscCacheSwr ?? CDN_MAX_AGE) // stale-while-revalidate
const BROWSER_MAX_AGE = Number(pcfg.rscCacheBrowserMaxAge ?? 0)
const MAX_ENTRY_BYTES = Number(pcfg.rscCacheMaxEntryBytes ?? 1_000_000)

/**
 * Driver programado pelo dev. O FluxStack só define o CONTRATO (`CacheDriver`,
 * em core/types/cache.ts); o dev implementa o storage que quiser e o injeta:
 *
 *   import { setRscCacheDriver } from '@core/plugins/built-in/rsc'
 *   setRscCacheDriver(new MeuDriver())   // antes de framework.use(rscPlugin)
 *
 * Sem injeção, usa um store em memória do próprio core (MemoryPageStore). O app
 * padrão injeta o driver default do seu cacheManager em app/server/index.ts.
 */
let customDriver: RscCacheStore | null = null
const fallbackStore = new MemoryPageStore()

/** Programa o driver de cache de página. Aceita qualquer `CacheDriver` (ou `null` p/ resetar). */
export function setRscCacheDriver(driver: RscCacheStore | null): void {
  customDriver = driver
  buildStore = null
}

/** Em produção, o driver com as chaves e as páginas geradas deste build (ver ./prerender.ts). */
let buildStore: RscCacheStore | null = null
let manifest: PrerenderManifest | null = null

function buildManifest(): PrerenderManifest {
  if (manifest) return manifest
  const found = readPrerenderManifest(dirname(PROD_RSC_HANDLER))
  if (found.pages.length > 0 && found.actionKeyId !== actionKeyId()) {
    // Os valores cifrados nas páginas prontas não abririam: elas são montadas ao ligar ou na visita.
    console.warn('[RSC] RSC_ACTIONS_KEY não é a mesma do build: as páginas geradas nele não serão usadas.')
    return (manifest = { ...found, pages: [] })
  }
  return (manifest = found)
}

/** Resolve o driver: o programado pelo app/dev, senão o store em memória do core. */
function pageStore(): RscCacheStore {
  const driver = customDriver ?? fallbackStore
  if (isDevelopment()) return driver
  return (buildStore ??= createBuildStore(driver, {
    rscDir: dirname(PROD_RSC_HANDLER),
    manifest: buildManifest(),
    hooksHash: pluginHooksHash,
  }))
}

// `cached()` e revalidateTag usam o mesmo driver, em dev e também sem páginas (backend-only).
pageCacheRegistry.configure({ store: pageStore, ttl: CACHE_TTL, dev: isDevelopment() })

/** Limites das Server Actions (ver ./action-gate.ts). */
const actionGate = (): ActionGateOptions => ({
  maxBodyBytes: pluginsConfig.rscActionsMaxBodyBytes,
  trustProxy: isTrustProxyEnabled(),
  allowedOrigins: pluginsConfig.rscActionsAllowedOrigins,
})

const SESSION_COOKIE = (sessionConfig as { cookieName?: string }).cookieName ?? 'fluxstack_session'

/** Páginas do build remontadas ao ligar, em segundo plano. */
const MAX_BOOT_REFRESH = 200

const PLUGIN_PRIORITY = 860 // > vite (800)
const IS_DEV = isDevelopment()

/** id do entry rsc no runner (dev) — relativo ao root app/client */
const RSC_ENTRY_ID = '/src/framework/entry.rsc.tsx'
/** caminho do handler RSC buildado (prod) e dos assets do client */
const PROD_RSC_HANDLER = join(process.cwd(), 'app', 'client', 'dist', 'rsc', 'index.js')
const DEV_PUBLIC_DIR = join(process.cwd(), 'app', 'client', 'public')
const PROD_CLIENT_DIR = join(process.cwd(), 'app', 'client', 'dist', 'client')

/** O que o entry RSC exporta. */
interface RscEntry {
  default: RscHandler
  staticPaths?: string[]
  sitemapPaths?: () => Promise<string[]>
  hasPage?: (path: string) => boolean
  isPersonal?: (path: string) => boolean
  isShared?: (path: string) => boolean
  renderParts?: ServePageOptions['renderParts']
  pagePattern?: (path: string) => string | undefined
  clientBuild?: () => Promise<string | undefined>
  handleAction?: (request: Request, caller: { ip: string; pluginHooksHash: string }) => Promise<Response>
}

/** Compactar aqui ou deixar com o proxy (HTTP_COMPRESSION). Em dev, não: é tudo local. */
const COMPRESS = !IS_DEV && serverConfig.server.compression

/** Arquivos do build, lidos no primeiro pedido. */
let assets: AssetServer | null = null

/** App Elysia: IP do socket e rotas POST declaradas pelo app. */
let host: Elysia | null = null

const hasPostRoute = (path: string) => host !== null && hasRoute(host, 'POST', path)

/** Vite dev server (dev) — capturado do vitePlugin. */
let viteServer: Pick<ViteDevServer, 'environments'> | null = null
/** Entry RSC buildado (prod) — importado uma vez e cacheado. */
let prodEntry: RscEntry | null = null

/** Normaliza a URL da request para absoluta (handler RSC precisa de URL completa). */
function absoluteUrl(ctx: RequestContext): string {
  try {
    return new URL(ctx.request.url).href
  } catch {
    const host = ctx.request.headers.get('host') || `${clientConfig.vite.host}:3000`
    const proto = ctx.request.headers.get('x-forwarded-proto') || 'http'
    const q = ctx.request.url.indexOf('?')
    const search = q === -1 ? '' : ctx.request.url.slice(q)
    return `${proto}://${host}${ctx.path}${search}`
  }
}

/** Carrega o entry RSC (dev via runner, prod via import do build). */
async function getEntry(): Promise<RscEntry | null> {
  if (IS_DEV) {
    if (!viteServer) return null
    // Import só aqui: em produção o Vite não está instalado.
    const { isRunnableDevEnvironment } = await import('vite')
    const rscEnv = viteServer.environments.rsc
    if (!rscEnv || !isRunnableDevEnvironment(rscEnv)) return null
    return rscEnv.runner.import<RscEntry>(RSC_ENTRY_ID)
  }
  if (!prodEntry) {
    if (!existsSync(PROD_RSC_HANDLER)) return null
    prodEntry = (await import(/* @vite-ignore */ PROD_RSC_HANDLER)) as RscEntry
  }
  return prodEntry
}

const getHandler = async (): Promise<RscHandler | null> => (await getEntry())?.default ?? null

async function isPage(path: string): Promise<boolean> {
  if (isPageRoute(path)) return true
  return mayBePage(path) && (await getEntry())?.hasPage?.(path) === true
}

/** O mesmo, para o `proxy`. Carrega as páginas antes de responder: até lá não se sabe quais são os idiomas do site. */
export async function isPageAddress(path: string): Promise<boolean> {
  if (!host || !(isPageRoute(path) || mayBePage(path))) return isPageRoute(path)
  // Páginas que não carregam não atendem ninguém: quem mostra o erro é o plugin.
  await getEntry().catch(() => null)
  return isPage(path).catch(() => isPageRoute(path))
}

/** `/%61dmin` → `/admin`: um endereço por página. */
function redirectTo(path: string, search: string): Response {
  const headers = { 'Cache-Control': 'private, no-store' }
  return path.endsWith('.rsc')
    ? new Response(null, {
        status: 204,
        headers: { ...headers, [REDIRECT_HEADER]: (path.slice(0, -4) || '/') + search },
      })
    : new Response(null, { status: 308, headers: { ...headers, Location: path + search } })
}

/** Diz qual é o JavaScript deste build. Fora do cache de página: vale também para cópia guardada e 304. */
async function withBuild(path: string, response: Response): Promise<Response> {
  const build = !IS_DEV && path.endsWith('.rsc') && (await (await getEntry())?.clientBuild?.())
  if (build) response.headers.set(BUILD_HEADER, build)
  return response
}

const visitorIP = (request: Request) =>
  resolveClientIP(request, {
    trustProxy: trustedProxyHops(),
    socketAddress: host?.server?.requestIP(request)?.address,
  })

/** O nome da página nas métricas e nos erros: o padrão da rota, não o endereço. */
async function nameRequest(path: string): Promise<void> {
  const request = currentRequest()
  if (request) request.route = (await getEntry())?.pagePattern?.(path)
}

const failed = () =>
  new Response('Erro interno do servidor', {
    status: 500,
    headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'private, no-store' },
  })

/**
 * Dev com o HOST aberto na rede: o React escreve mensagem e pilha dos erros dentro da página, e só quem está nesta
 * máquina pode ver. Para os outros a página é montada inteira antes de sair e, se algo falhou, vai só o aviso.
 */
async function hideDetails({ request }: RequestContext, response: Response): Promise<Response> {
  const { headers } = request
  const address = host?.server?.requestIP(request)?.address
  if (isLocalVisitor(address, headers.get('host'), headers.get('x-forwarded-for'))) {
    devTools.current?.pageDone()
    return response
  }
  const body = await response.arrayBuffer()
  return currentRequest()?.failed ? failed() : new Response(body.byteLength > 0 ? body : null, response)
}

/** Server Action: chamada pelo JavaScript da página ou por um formulário comum. */
async function respondToAction(ctx: RequestContext): Promise<Response> {
  const ip = visitorIP(ctx.request)
  // O corpo ainda não foi lido: quem lê, com limite, é o serveAction.
  const request = new Request(absoluteUrl(ctx), ctx.request)
  return serveAction(
    request,
    async (action) => {
      const handle = (await getEntry())?.handleAction
      return handle
        ? handle(action, { ip, pluginHooksHash: pluginHooksHash() })
        : refuse(503, 'Servidor iniciando. Tente de novo.')
    },
    actionGate(),
  )
}

/** Regras de cache/Set-Cookie/Vary/status: ver ./serve.ts */
function pageOptions(): ServePageOptions {
  return {
    store: pageStore(),
    registry: pageCacheRegistry,
    cacheEnabled: CACHE_ENABLED,
    ttl: CACHE_TTL,
    swr: SWR,
    browserMaxAge: BROWSER_MAX_AGE,
    maxEntryBytes: MAX_ENTRY_BYTES,
    sessionCookie: SESSION_COOKIE,
    // Hash confiável dos plugin client-hooks (calculado NESTE processo, onde
    // os hooks são registrados) — o entry RSC roda em ambiente isolado.
    handlerHeaders: { 'x-plugin-hooks-hash': pluginHooksHash() },
    // Cold-start (dev): a 1ª render pode suspender enquanto o grafo client
    // carrega; um retry cobre. Em prod o handler já está pronto.
    attempts: IS_DEV ? 2 : 1,
  }
}

/** Remonta uma página guardada, como um visitante anônimo. */
async function rebuildPage(key: string): Promise<unknown> {
  const handler = await getHandler()
  if (!handler) return
  const [variant = 'html', ...rest] = key.slice(PAGE_CACHE_PREFIX.length).split(':')
  const path = rest.join(':')
  const url = `http://localhost${path}${variant === 'rsc' ? '.rsc' : ''}`
  const scope = newScope()
  const result = await runInScope(scope, () =>
    producePage(new Request(url), handler, { ...pageOptions(), whole: true }),
  )
  // Falhou agora: a cópia do build, se houver, continua valendo.
  if (scope.errors.length > 0) throw scope.errors[0]
  return result
}

/** `/sitemap.xml` ou `/robots.txt`. Sem APP_URL o endereço vem do pedido, e a resposta não pode ficar num CDN. */
async function seoFile(ctx: RequestContext): Promise<Response> {
  const base = appConfig.url || new URL(absoluteUrl(ctx)).origin
  const headers = { 'Cache-Control': appConfig.url ? 'public, max-age=300' : 'private, no-store' }
  if (ctx.path === '/robots.txt') {
    return new Response(robotsTxt(base), { headers: { ...headers, 'Content-Type': 'text/plain; charset=utf-8' } })
  }
  try {
    const pages = (await (await getEntry())?.sitemapPaths?.()) ?? []
    return new Response(await sitemapXml(base, pages), { headers: { ...headers, 'Content-Type': 'application/xml' } })
  } catch (error) {
    reportError(error, { source: 'page', name: '/sitemap.xml' })
    return new Response(null, { status: 500 })
  }
}

export const rscPlugin: Plugin = {
  name: 'rsc',
  version: FLUXSTACK_VERSION,
  description: 'Páginas renderizadas no servidor (React Server Components)',
  author: 'FluxStack Team',
  priority: PLUGIN_PRIORITY,
  category: 'rendering',
  tags: ['rsc', 'react', 'server-components'],
  dependencies: [],

  setup: async (context: PluginContext) => {
    if (!(pluginsConfig as Record<string, unknown>).rscEnabled) {
      context.logger.debug('Plugin rsc desligado (ligue com RSC_ENABLED=true)')
      return
    }
    if (!IS_DEV && !existsSync(PROD_RSC_HANDLER)) {
      context.logger.warn(
        `RSC: handler buildado não encontrado (${PROD_RSC_HANDLER}). Rode o build com RSC_ENABLED=true.`,
      )
      return
    }
    if (!IS_DEV) assertActionKey()
    host = getElysiaApp(context)
    context.logger.debug(`RSC plugin active (priority ${PLUGIN_PRIORITY}, ${IS_DEV ? 'dev' : 'prod'})`)
  },

  // DEV: captura o Vite dev server (do vitePlugin) para o runner. PROD: cache.
  onServerStart: async (context: PluginContext) => {
    if (!(pluginsConfig as Record<string, unknown>).rscEnabled) return
    if (!IS_DEV) {
      // PROD: liga revalidateTag/revalidatePath e prepara as páginas fixas em
      // segundo plano, para nem a primeira visita esperar o render.
      if (!CACHE_ENABLED) return
      pageCacheRegistry.configure({ store: pageStore, ttl: CACHE_TTL, rebuild: rebuildPage })
      void getEntry()
        .then((entry) =>
          pageCacheRegistry.schedule([
            ...(entry?.staticPaths ?? []).map((path) => normalizeCacheKey(path).key),
            // As do build além do limite são remontadas na primeira visita.
            ...buildManifest()
              .pages.slice(0, MAX_BOOT_REFRESH)
              .map((page) => page.key),
          ]),
        )
        .catch((err) =>
          context.logger.warn('RSC: não foi possível preparar as páginas ao ligar', { error: String(err) }),
        )
      return
    }
    const cfg = (context as PluginContext & { viteConfig?: { server?: ViteDevServer } }).viteConfig
    if (cfg?.server) {
      viteServer = cfg.server
      context.logger.debug('RSC: Vite dev server capturado para o runner')
    }
  },

  // Antes da validação: o formulário sem JavaScript não tem como mandar o token CSRF, e a
  // origem do envio faz esse papel. O que é liberado aqui só pode virar uma ação.
  onRequest: async (ctx: RequestContext & { originVerified?: boolean }) => {
    if (ctx.method !== 'POST' || !pluginsConfig.rscEnabled) return
    if (claimsAction(ctx.request, ctx.path, hasPostRoute, await isPage(ctx.path)) !== 'form') return
    ctx.originVerified = isSameOrigin(ctx.request, actionGate())
  },

  onBeforeRoute: async (ctx: RequestContext) => {
    if (!(pluginsConfig as Record<string, unknown>).rscEnabled) return
    if (ctx.method === 'POST' && claimsAction(ctx.request, ctx.path, hasPostRoute, await isPage(ctx.path))) {
      ctx.handled = true
      await nameRequest(ctx.path)
      const response = await withBuild(ctx.path, await respondToAction(ctx))
      ctx.response = IS_DEV ? await hideDetails(ctx, response) : response
      return
    }
    if (ctx.method !== 'GET') return

    // PROD: servir assets buildados (/assets/*, /favicon.svg) do dist/client.
    if (!IS_DEV && !isPageRoute(ctx.path)) {
      assets ??= createAssetServer(PROD_CLIENT_DIR, { compress: COMPRESS })
      const response = assets(ctx.request, ctx.path)
      if (response) {
        ctx.handled = true
        ctx.response = response
        return
      }
    }
    // dev: o arquivo de public/ é do Vite
    if (IS_DEV && mayBePage(ctx.path) && existsSync(join(DEV_PUBLIC_DIR, ctx.path))) return
    if (host && ownsPath(host, ctx.path)) return

    if (pluginsConfig.rscSitemap && (ctx.path === '/sitemap.xml' || ctx.path === '/robots.txt')) {
      ctx.handled = true
      ctx.response = await seoFile(ctx)
      return
    }

    // `/loja.parts.rsc` com o header: só as partes pessoais de `/loja`. Daqui em diante vale o endereço da página.
    const partsOf = pageOfParts(ctx.path, ctx.request.headers)
    const onlyParts = partsOf !== null
    const path = partsOf ?? ctx.path

    try {
      if (!(await isPage(path))) return // em dev, vai para o Vite
      const url = new URL(absoluteUrl(ctx))
      url.pathname = pageOfParts(url.pathname, ctx.request.headers) ?? url.pathname
      const plain = undisguisedPath(path)
      if (plain !== null) {
        ctx.handled = true
        ctx.response = redirectTo(plain, url.search)
        return
      }
      const handler = await getHandler()
      if (!handler) return // sem handler → fallback
      await nameRequest(path)

      const home = path === '/' ? preferredHome(ctx.request.headers) : null
      if (home !== null) {
        ctx.handled = true
        ctx.response = new Response(null, {
          status: 307,
          headers: { Location: home + url.search, 'Cache-Control': 'private, no-store' },
        })
        return
      }

      const request = withPlainEtag(new Request(url, { method: ctx.method, headers: ctx.request.headers }))
      const options = pageOptions()
      const entry = await getEntry()
      options.personal = entry?.isPersonal?.(path) === true
      options.shared = entry?.isShared?.(path) === true
      if (entry?.renderParts) options.renderParts = entry.renderParts
      options.onlyParts = onlyParts
      options.handlerHeaders = { ...options.handlerHeaders, [VISITOR_IP_HEADER]: visitorIP(ctx.request) }
      const response = await runInScope(newScope(), () => servePage(request, handler, options))
      ctx.handled = true
      if (IS_DEV) ctx.response = await hideDetails(ctx, response)
      else ctx.response = await withBuild(path, COMPRESS ? await compressResponse(request, response) : response)
    } catch (err) {
      // Com digest, o render já o registrou.
      if (!errorDigest(err)) reportError(err, { source: 'page' })
      ctx.handled = true
      // Em produção, sem detalhes do erro para o visitante.
      const page = devTools.current?.errorPage(err)
      ctx.response = page ? await hideDetails(ctx, page) : failed()
    }
  },
}

export default rscPlugin
