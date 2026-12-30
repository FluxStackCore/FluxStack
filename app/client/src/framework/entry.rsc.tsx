// ENTRY RSC do FluxStack. Default export = handler chamado pelo Elysia.
import { generateCsrfToken, buildCsrfCookie, hasCsrfCookie } from './csrf'
import { REDIRECT_HEADER } from '@core/utils/rsc-action'
import { RSC_CONTENT_TYPE } from './navigation'
import { renderRoute, resolveLocation } from './render-route'
import { matchRoute, resolvePage, routes, type ResolvedPage } from './routes'

/** Páginas de endereço fixo e cacheáveis: o rscPlugin as prepara ao ligar o servidor. */
export const staticPaths = routes.filter((r) => !r.dynamic && r.cache !== false).map((r) => r.path)

/** Há uma página neste endereço? `/tags/next.js` parece arquivo; só a tabela de rotas sabe. */
export const hasPage = (path: string) => /^\/[^:*]/.test(matchRoute(path)?.route.path ?? '')

/** `/assets/index-CuVjIh3l.js`: identifica o JavaScript deste build. */
export async function clientBuild(): Promise<string | undefined> {
  const script = await import.meta.viteRsc.loadBootstrapScriptContent('index')
  const file = /import\("([^"]+)"\)/.exec(script)?.[1]
  return file && new URL(file, 'http://localhost').pathname
}

/** Usado pelo build para gerar as páginas. */
export { prerenderPaths } from './prerender'

/** Server Actions: o rscPlugin chama depois de conferir origem e tamanho. */
export { handleAction } from './run-action'

/** Regras de cache da página → headers lidos (e removidos) pelo rscPlugin.
 *  x-rsc-cache: 'off' = não cacheia; 'ttl:<n>' = TTL próprio; ausente = padrão.
 *  x-rsc-cache-tags: ver revalidateTag. */
function cacheHeaders({ route, params }: ResolvedPage): Record<string, string> {
  const cache = route?.cache
  if (cache === false) return { 'x-rsc-cache': 'off' }
  const tags = typeof cache?.tags === 'function' ? cache.tags(params) : cache?.tags
  return {
    ...(cache?.revalidate !== undefined ? { 'x-rsc-cache': `ttl:${cache.revalidate}` } : {}),
    ...(tags?.length ? { 'x-rsc-cache-tags': tags.map(encodeURIComponent).join(',') } : {}),
  }
}

export default async function handler(request: Request): Promise<Response> {
  const url = new URL(request.url)
  const isRscNav = url.pathname.endsWith('.rsc')
  const page = resolvePage(url.pathname.replace(/\.rsc$/, '') || '/')

  const result = await renderRoute(page, {
    variant: isRscNav ? 'rsc' : 'html',
    // O hash dos plugin client-hooks (SRI) é estável e vem via header do rscPlugin
    // (o entry roda em ambiente isolado onde o singleton de hooks está vazio).
    pluginHooksHash: request.headers.get('x-plugin-hooks-hash') ?? undefined,
  })

  if ('redirect' in result) {
    const location = resolveLocation(result.redirect, new URL(page.pathname, url).href)
    return isRscNav
      ? new Response(null, { status: 204, headers: { [REDIRECT_HEADER]: location } })
      : new Response(null, { status: result.status, headers: { Location: location } })
  }

  const headers = new Headers({
    'Content-Type': isRscNav ? RSC_CONTENT_TYPE : 'text/html; charset=utf-8',
    ...cacheHeaders(page),
  })
  // CSRF via SSR (model Next): o token vai SÓ no cookie XSRF-TOKEN (não no HTML),
  // então o HTML é user-agnostic e cacheável. O client lê o token do cookie.
  if (!isRscNav && !hasCsrfCookie(request.headers.get('cookie'))) {
    headers.set('Set-Cookie', buildCsrfCookie(generateCsrfToken(), url.protocol === 'https:'))
  }
  return new Response(result.body, { status: result.status, headers })
}

if (import.meta.hot) {
  import.meta.hot.accept()
}
