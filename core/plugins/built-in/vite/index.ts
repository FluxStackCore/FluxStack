import type { FluxStack, PluginContext, RequestContext } from '@core/plugins/types'
import { getElysiaApp } from '@core/plugins/host-app'
import { isLocalVisitor } from '@core/utils/local-visitor'
import { ownsPathInDev } from '@core/plugins/built-in/rsc/app-routes'
import { FLUXSTACK_VERSION } from '@core/utils/version'
import { clientConfig, pluginsConfig, serverConfig } from '@config'
import { createAssetServer } from '@core/server/http/assets'
import { isDevelopment } from '@core/utils/helpers'
import { isPageRoute, mayBePage } from '@core/utils/page-route'
import { NotFoundError, type Elysia } from 'elysia'
import { existsSync } from 'fs'

type Plugin = FluxStack.Plugin

const PLUGIN_PRIORITY = 800
const INDEX_FILE = 'index.html'

/** Cached at module load — NODE_ENV does not change at runtime */
const IS_DEV = isDevelopment()

function clientDir(): string {
  if (existsSync('client')) return 'client'
  if (existsSync('dist/client')) return 'dist/client'
  return (clientConfig.build.outDir as string) ?? 'dist/client'
}

/** SPA em produção: os arquivos do build e, para endereço de página, o index.html. */
export function createStaticFallback(baseDir = clientDir()) {
  if (!existsSync(baseDir)) {
    throw new Error(
      `A pasta de arquivos estáticos "${baseDir}" não existe. Rode o build antes, ou confira a configuração.`,
    )
  }
  const serve = createAssetServer(baseDir, { compress: serverConfig.server.compression })

  return (c: { request?: Request }) => {
    const req = c.request
    if (!req) return undefined

    // Fast pathname extraction — avoid full URL parse when possible
    const rawUrl = req.url
    let pathname: string
    const qIdx = rawUrl.indexOf('?')
    const pathPart = qIdx === -1 ? rawUrl : rawUrl.slice(0, qIdx)

    // Handle absolute URLs (http://...) vs relative paths
    if (pathPart.charCodeAt(0) === 47) {
      // '/'
      pathname = pathPart
    } else {
      // Absolute URL — find the path after ://host
      const protoEnd = pathPart.indexOf('://')
      if (protoEnd !== -1) {
        const slashIdx = pathPart.indexOf('/', protoEnd + 3)
        pathname = slashIdx === -1 ? '/' : pathPart.slice(slashIdx)
      } else {
        pathname = pathPart
      }
    }

    const file = serve(req, pathname)
    if (file) return file
    // O index.html é a resposta para endereços de página. Rota da API ou arquivo que não existe é 404.
    // `/tags/next.js` aberto pelo navegador pode ser rota do app; pedido por um <script>, não.
    const opened = mayBePage(pathname) && req.headers.get('accept')?.includes('text/html')
    if (!isPageRoute(pathname) && !opened) throw new NotFoundError()
    return serve(req, `/${INDEX_FILE}`)
  }
}

/** Onde o Vite abriu. Definido no setup; até lá, o endereço configurado. */
let viteUrl = `http://${clientConfig.vite.host}:${clientConfig.vite.port}`
let warnedUnreachable = false

let host: Elysia | null = null

/** Abre um arquivo no editor desta máquina. */
const OPENS_EDITOR = /^\/(?:__open-in-editor|@fluxstack\/editor)$/

function isLocal(request: Request): boolean {
  const { headers } = request
  return isLocalVisitor(host?.server?.requestIP(request)?.address, headers.get('host'), headers.get('x-forwarded-for'))
}

/** Proxy request to Vite dev server — streams the response body */
async function proxyToVite(ctx: RequestContext): Promise<void> {
  if (OPENS_EDITOR.test(ctx.path) && !isLocal(ctx.request)) {
    ctx.handled = true
    ctx.response = new Response(null, { status: 403 })
    return
  }
  try {
    // Parse URL (handle relative URLs)
    let url: URL
    try {
      url = new URL(ctx.request.url)
    } catch {
      const reqHost = ctx.request.headers.get('host') || 'localhost'
      const protocol = ctx.request.headers.get('x-forwarded-proto') || 'http'
      url = new URL(ctx.request.url, `${protocol}://${reqHost}`)
    }

    const response = await fetch(`${viteUrl}${ctx.path}${url.search}`, {
      method: ctx.method,
      headers: ctx.headers,
      ...(ctx.method !== 'GET' && ctx.method !== 'HEAD' && ctx.request.body ? { body: ctx.request.body } : {}),
    })

    ctx.handled = true
    // A página de falha do Vite traz código e pilha.
    if (response.status >= 500 && !isLocal(ctx.request)) {
      ctx.response = new Response(null, { status: response.status })
      return
    }
    // Stream the response body instead of buffering the entire payload in memory
    ctx.response = new Response(response.body, {
      status: response.status,
      statusText: response.statusText,
      headers: response.headers,
    })
  } catch (error) {
    // Sem o Vite a página aparece, mas sem CSS nem JavaScript: o motivo precisa ficar visível.
    if (!warnedUnreachable || clientConfig.vite.enableLogging) {
      warnedUnreachable = true
      console.warn(`Vite não respondeu em ${viteUrl}; a página fica sem CSS e JavaScript. ${error}`)
    }
  }
}

export const vitePlugin: Plugin = {
  name: 'vite',
  version: FLUXSTACK_VERSION,
  description: 'Vite no desenvolvimento e arquivos do build em produção',
  author: 'FluxStack Team',
  priority: PLUGIN_PRIORITY,
  category: 'development',
  tags: ['vite', 'development', 'hot-reload'],
  dependencies: [],

  setup: async (context: PluginContext) => {
    if (!pluginsConfig.viteEnabled) {
      context.logger.debug('Plugin do Vite desligado')
      return
    }

    if (!IS_DEV) {
      // Em prod com RSC, o rscPlugin serve o HTML (handler buildado) e os assets
      // (app/client/dist/client). O static fallback do vite procuraria dist/client
      // (que não existe nesse layout) e quebraria — então pulamos.
      if ((pluginsConfig as Record<string, unknown>).rscEnabled) {
        context.logger.debug('Produção com RSC: quem serve os arquivos é o plugin rsc')
        return
      }
      context.logger.debug('Produção: servindo os arquivos do build')
      getElysiaApp(context).all('*', createStaticFallback())
      return
    }

    host = getElysiaApp(context)
    const { setupViteDev } = await import('./vite-dev')
    viteUrl = (await setupViteDev(context)) ?? viteUrl
  },

  onServerStart: async (context: PluginContext) => {
    if (!pluginsConfig.viteEnabled) return

    if (!IS_DEV) {
      context.logger.debug('Arquivos estáticos prontos')
      return
    }

    context.logger.debug(`Vite ligado em ${clientConfig.vite.host}:${clientConfig.vite.port}`)
  },

  onBeforeRoute: async (ctx: RequestContext) => {
    if (!IS_DEV) return

    const shouldSkip = pluginsConfig.viteExcludePaths.some(
      (prefix: string) => ctx.path === prefix || ctx.path.startsWith(prefix + '/'),
    )

    // Rota do app fora de /api (`/webhook`, `/feed.xml`): responde ela, como em produção.
    if (!shouldSkip && !(host && ownsPathInDev(host, ctx.method, ctx.path))) {
      await proxyToVite(ctx)
    }
  },
}

export default vitePlugin
