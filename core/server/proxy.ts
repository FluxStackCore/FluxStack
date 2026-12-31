/**
 * Regras de pedido num lugar só: redirecionar, responder no lugar e acrescentar headers.
 *
 *   // app/server/proxy.ts
 *   import { defineProxy } from '@core/server/proxy'
 *   import { currentUser } from '@server/page'
 *
 *   export const proxy = defineProxy(async ({ path, redirect, next }) => {
 *     if (path === '/blog-antigo') return redirect('/blog', 308)
 *     if (path.startsWith('/painel') && !(await currentUser())) return redirect('/entrar')
 *     return next({ headers: { 'X-Frame-Options': 'DENY' } })
 *   })
 *   // app/server/index.ts: framework.use(proxy)
 *
 * Isto leva quem não entrou para o login; NÃO é a permissão. Uma Server Action é aceita em qualquer endereço de
 * página, e os Live Components usam `/api/live/*`: quem pode o quê se confere na página, na ação e no componente.
 *
 * Guia: https://github.com/FluxStackCore/FluxStack/blob/main/LLMD/resources/request-rules.md
 */
import { posix } from 'path'
import type { Elysia } from 'elysia'
import type { Plugin, PluginContext, RequestContext } from '@core/plugins/types'
import { getElysiaApp } from '@core/plugins/host-app'
import { pageVisitor, requestRules, watchVisitor } from '@core/plugins/built-in/rsc/action-context'
import { isPageAddress } from '@core/plugins/built-in/rsc'
import { reportError } from '@core/server/monitoring/errors'
import { resolveClientIP, trustedProxyHops } from '@core/utils/client-ip'
import { isDevelopment } from '@core/utils/helpers'
import type { Href } from '@core/utils/href'
import { localPath, splitLanguage } from '@core/utils/page-language'
import { isPageRoute, mayBePage, pagePath, undisguisedPath } from '@core/utils/page-route'
import { currentScope, type RuleOutcome } from '@core/utils/request-scope'
import { ACTION_HEADER, pageOfParts, REDIRECT_HEADER, VISITOR_IP_HEADER } from '@core/utils/rsc-action'
import { changeHeaders } from './http/change-headers'
import { decodePath } from './http/path'

type RedirectStatus = 301 | 302 | 303 | 307 | 308

interface Redirect {
  redirect: string
  status: RedirectStatus | undefined
}
interface Next {
  next: Headers
}

export interface ProxyRequest {
  /**
   * O endereço como o roteador o entende, e decodificado: sem `.rsc`, sem o idioma e sem barra no fim.
   * `/en/pre%C3%A7os.rsc` → `/preços`. Uma barra que faz parte de um nome continua `%2F`.
   */
  path: string
  /** O idioma da página, num site com vários. */
  lang: string | undefined
  method: string
  searchParams: URLSearchParams
  /**
   * Leva a outro endereço: na primeira visita, na navegação pelo link e na resposta a uma Server Action. Um endereço
   * daqui continua no idioma de quem pediu, a não ser que já traga um. Sem `status`: 307, ou 303 se o pedido grava.
   */
  redirect(to: Href, status?: RedirectStatus): Redirect
  /** Segue para a página ou a rota. `headers` vão na resposta, seja ela qual for. */
  next(options?: { headers?: HeadersInit }): Next
}

/** `redirect()`, `next()` ou uma `Response`, que responde no lugar. */
export type ProxyAnswer = Redirect | Next | Response
export type ProxyRule = (request: ProxyRequest) => ProxyAnswer | Promise<ProxyAnswer>

const NO_STORE = 'private, no-store'
/** Antes das páginas (860), do Vite (800) e de qualquer plugin com prioridade por nome. */
const PRIORITY = 10_000
const VITE_OWN = /^\/(?:@|src\/|node_modules\/|\.live-stubs\/|__open-in-editor$)/
/** Quem os serve decodifica o caminho inteiro, até a barra (core/server/plugins/static-files-plugin.ts). */
const FILES = /^\/api\/(?:uploads|static)\//

/** Para comparar com um texto: `/pre%C3%A7os` → `/preços`. `%2F` fica, para não virar separador. */
function readable(path: string): string {
  try {
    return path
      .split('/')
      .map((part) => decodeURIComponent(part).replaceAll('/', '%2F'))
      .join('/')
  } catch {
    return path
  }
}

const tidy = (path: string) => path.replace(/\/{2,}/g, '/').replace(/(.)\/$/, '$1')

/** O que a regra vê de um endereço. As páginas usam as funções do roteador delas (framework/route-table.ts). */
export function rulePath(pathname: string, isPage: boolean): Pick<ProxyRequest, 'path' | 'lang'> {
  const plain = undisguisedPath(pathname) ?? pathname
  if (isPage) {
    const { lang, path } = splitLanguage(plain.replace(/\.rsc$/, '') || '/')
    // Um [...resto] ignora barras repetidas: `/docs//a` abre a mesma página que `/docs/a`.
    return { path: tidy(readable(pagePath(path) ?? path)), lang }
  }
  const isFile = FILES.test(plain) || mayBePage(plain)
  const path = isFile ? posix.normalize(decodePath(plain) ?? plain).normalize() : readable(plain)
  return { path: tidy(path), lang: undefined }
}

function locationOf(to: string, lang: string | undefined): string {
  const site = 'http://localhost'
  const url = new URL(to, to.startsWith('/') ? site : undefined)
  if (url.origin !== site || !to.startsWith('/')) return url.href
  const address = url.pathname + url.search + url.hash
  return splitLanguage(address).path === address ? localPath(address, lang) : address
}

function redirectResponse({ request, path }: RequestContext, isPage: boolean, to: string, status?: number): Response {
  const headers = new Headers({ 'Cache-Control': NO_STORE })
  // O `fetch` da navegação e o da Server Action seguiriam um 307 sozinhos, e receberiam HTML.
  if (isPage && (path.endsWith('.rsc') || request.headers.has(ACTION_HEADER))) {
    headers.set(REDIRECT_HEADER, to)
    return new Response(null, { status: 204, headers })
  }
  headers.set('Location', to)
  return new Response(null, { status: status ?? (/^(GET|HEAD)$/.test(request.method) ? 307 : 303), headers })
}

/** Uma resposta da regra pode depender de quem pediu: sem dizer nada, ninguém a guarda. */
function ownResponse(response: Response): Response {
  if (response.headers.has('cache-control')) return response
  return changeHeaders(response, (headers) => headers.set('Cache-Control', NO_STORE))
}

export function defineProxy(rule: ProxyRule): Plugin {
  let host: Elysia | null = null

  async function answer(ctx: RequestContext, url: URL, isPage: boolean, outcome: RuleOutcome) {
    const { request } = ctx
    const { path, lang } = rulePath(url.pathname, isPage)
    const socketAddress = host?.server?.requestIP(request)?.address
    const headers = new Headers(request.headers)
    headers.set(VISITOR_IP_HEADER, resolveClientIP(request, { trustProxy: trustedProxyHops(), socketAddress }))

    const result = await watchVisitor(
      pageVisitor(new Request(url, { headers })),
      () =>
        rule({
          path,
          lang,
          method: request.method,
          searchParams: url.searchParams,
          redirect: (redirect, status) => ({ redirect, status }),
          next: (options) => ({ next: new Headers(options?.headers) }),
        }),
      () => (outcome.personal = true),
    )
    if (result instanceof Response) return ownResponse(result)
    if (result && 'redirect' in result) {
      return redirectResponse(ctx, isPage, locationOf(result.redirect, lang), result.status)
    }
    // Um `return` esquecido antes de redirect() deixaria todos passarem.
    if (!result) throw new Error('proxy: a regra não devolveu nada. Falta um `return next()` ou `return redirect(...)`')
    outcome.headers = result.next
    return undefined
  }

  return {
    name: 'proxy',
    description: 'Regras de pedido do projeto (app/server/proxy.ts)',
    priority: PRIORITY,
    category: 'core',

    setup: (context: PluginContext) => {
      host = getElysiaApp(context)
      requestRules.active = true
    },

    onBeforeRoute: async (ctx: RequestContext) => {
      const scope = currentScope()
      // O GET que responde a um HEAD: a regra já rodou.
      if (scope?.rule) return
      const outcome: RuleOutcome = { personal: false }
      if (scope) scope.rule = outcome

      const url = new URL(ctx.request.url)
      url.pathname = pageOfParts(url.pathname, ctx.request.headers) ?? url.pathname
      // JavaScript e CSS do site: iguais para todos, e dezenas por página.
      if (url.pathname.startsWith('/assets/') && !isPageRoute(url.pathname)) return
      if (isDevelopment() && VITE_OWN.test(url.pathname)) return
      try {
        const isPage = await isPageAddress(undisguisedPath(url.pathname) ?? url.pathname)
        const response = await answer(ctx, url, isPage, outcome)
        if (!response) return
        ctx.response = response
      } catch (error) {
        // Uma regra que quebrou não decidiu nada: ninguém passa.
        reportError(error, { source: 'route', name: 'proxy' })
        ctx.response = Response.json(
          { success: false, error: 'INTERNAL_SERVER_ERROR' },
          { status: 500, headers: { 'Cache-Control': NO_STORE } },
        )
      }
      ctx.handled = true
    },
  }
}
