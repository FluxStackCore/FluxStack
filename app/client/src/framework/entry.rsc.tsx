// ENTRY RSC do FluxStack. Default export = handler chamado pelo Elysia.
import { pageVisitor } from '@core/plugins/built-in/rsc/action-context'
import { REDIRECT_HEADER, WHOLE_HEADER } from '@core/utils/rsc-action'
import { RSC_CONTENT_TYPE } from './navigation'
import { renderRoute, resolveLocation } from './render-route'
import { everyLanguage } from '@core/utils/page-language'
import { addressOf, loadPages, matchRoute, resolvePage, routes, type ResolvedPage } from './routes'

await loadPages()

/** Páginas de endereço fixo e cacheáveis: o rscPlugin as prepara ao ligar o servidor. */
export const staticPaths = routes.filter((r) => !r.dynamic && r.cache !== false).flatMap((r) => everyLanguage(r.path))

/** Há uma página neste endereço? `/tags/next.js` parece arquivo; só a tabela de rotas sabe. */
export const hasPage = (path: string) => /^\/[^:*]/.test(matchRoute(path)?.route.path ?? '')

/** A página é montada para cada pessoa? O rscPlugin nem consulta o cache para ela. */
export const isPersonal = (path: string) => matchRoute(path.replace(/\.rsc$/, '') || '/')?.route.cache === false

/** A página declara `cache = {...}`? A cópia dela serve a todos, com ou sem login. */
export const isShared = (path: string) => typeof matchRoute(path.replace(/\.rsc$/, '') || '/')?.route.cache === 'object'

/** O padrão da rota da página (`/blog/:slug`), para as métricas. */
export const pagePattern = (path: string) => matchRoute(path.replace(/\.rsc$/, '') || '/')?.route.path

/** `/assets/index-CuVjIh3l.js`: identifica o JavaScript deste build. */
export async function clientBuild(): Promise<string | undefined> {
  const script = await import.meta.viteRsc.loadBootstrapScriptContent('index')
  const file = /import\("([^"]+)"\)/.exec(script)?.[1]
  return file && new URL(file, 'http://localhost').pathname
}

/** O que o build mostra: avisos, e as páginas que não carregaram. */
export { brokenPages, warnings } from './routes'

/** Endereços que o build gera e os do sitemap.xml. */
export { prerenderPaths, sitemapPaths } from './prerender'

/** Server Actions: o rscPlugin chama depois de conferir origem e tamanho. */
export { handleAction } from './run-action'

/** Partes pessoais de uma página guardada (ver ./personal.tsx): o rscPlugin diz quais, tiradas da cópia dela. */
export { renderParts } from './render-route'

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
    whole: request.headers.has(WHOLE_HEADER),
    visitor: pageVisitor(request),
    // O hash dos plugin client-hooks (SRI) é estável e vem via header do rscPlugin
    // (o entry roda em ambiente isolado onde o singleton de hooks está vazio).
    pluginHooksHash: request.headers.get('x-plugin-hooks-hash') ?? undefined,
  })

  if ('redirect' in result) {
    const location = resolveLocation(result.redirect, new URL(addressOf(page), url).href)
    return isRscNav
      ? new Response(null, { status: 204, headers: { [REDIRECT_HEADER]: location } })
      : new Response(null, { status: result.status, headers: { Location: location } })
  }

  const headers = new Headers({
    'Content-Type': isRscNav ? RSC_CONTENT_TYPE : 'text/html; charset=utf-8',
    ...cacheHeaders(page),
  })
  return new Response(result.body, { status: result.status, headers })
}

if (import.meta.hot) {
  import.meta.hot.accept()
}
