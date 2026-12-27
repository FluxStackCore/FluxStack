// ENTRY RSC do FluxStack. Default export = handler chamado pelo Elysia.
import { renderToReadableStream } from '@vitejs/plugin-rsc/rsc'
import { RscDocument } from './RscRoot'
import { generateCsrfToken, buildCsrfCookie, hasCsrfCookie } from './csrf'
import { matchRoute, routes } from './routes'
import { reportRenderError } from '@core/plugins/built-in/rsc/scope'

/** Páginas de endereço fixo e cacheáveis: o rscPlugin as prepara ao ligar o servidor. */
export const staticPaths = routes.filter((r) => !r.dynamic && r.cache !== false).map((r) => r.path)

/** Usado pelo build para gerar as páginas. */
export { prerenderPaths } from './prerender'

/** Diretiva de cache da página → header lido pelo rscPlugin (override estilo Next).
 *  'off' = não cacheia esta rota; 'ttl:<n>' = cacheia com TTL custom. */
function cacheDirectiveHeader(pathname: string): string | null {
  const c = matchRoute(pathname)?.route.cache
  if (c === false) return 'off'
  if (c && typeof c === 'object' && typeof c.revalidate === 'number') return `ttl:${c.revalidate}`
  return null // sem diretiva → comportamento padrão do plugin
}

/** Tags declaradas pela página → header lido pelo rscPlugin (ver revalidateTag). */
function cacheTagsHeader(pathname: string): string | null {
  const match = matchRoute(pathname)
  const c = match?.route.cache
  if (!match || !c || !c.tags) return null
  const tags = typeof c.tags === 'function' ? c.tags(match.params) : c.tags
  return tags.map(encodeURIComponent).join(',') || null
}

export default async function handler(request: Request): Promise<Response> {
  const url = new URL(request.url)
  const isRscNav = url.pathname.endsWith('.rsc')
  const pathname = url.pathname.replace(/\.rsc$/, '') || '/'

  // CSRF via SSR (model Next): o token vai SÓ no cookie XSRF-TOKEN (não no HTML),
  // então o HTML é user-agnostic e cacheável. O client lê o token do cookie.
  // Geramos/setamos o cookie quando ainda não existe.
  const existing = hasCsrfCookie(request.headers.get('cookie'))

  // O hash dos plugin client-hooks (SRI) é estável e vem via header do rscPlugin
  // (o entry roda em ambiente isolado onde o singleton de hooks está vazio).
  const pluginHooksHash = request.headers.get('x-plugin-hooks-hash') ?? undefined

  // Diretiva de cache declarada pela página (override) → header pro rscPlugin.
  const cacheDirective = cacheDirectiveHeader(pathname)
  const cacheTags = cacheTagsHeader(pathname)

  // Rota inexistente → 404 (o RscPage renderiza o NotFound). O rscPlugin
  // preserva o status e não cacheia respostas ≠ 200.
  const status = matchRoute(pathname) ? 200 : 404

  const rscStream = renderToReadableStream(
    <RscDocument pathname={pathname} pluginHooksHash={pluginHooksHash} />,
    { onError: reportRenderError },
  )

  if (isRscNav) {
    const headers: Record<string, string> = { 'Content-type': 'text/x-component;charset=utf-8' }
    if (cacheDirective) headers['x-rsc-cache'] = cacheDirective
    if (cacheTags) headers['x-rsc-cache-tags'] = cacheTags
    return new Response(rscStream, { status, headers })
  }

  const ssrEntry = await import.meta.viteRsc.loadModule<
    typeof import('./entry.ssr')
  >('ssr', 'index')
  const htmlStream = await ssrEntry.handleSsr(rscStream)

  const headers: Record<string, string> = { 'Content-type': 'text/html' }
  if (cacheDirective) headers['x-rsc-cache'] = cacheDirective
  if (cacheTags) headers['x-rsc-cache-tags'] = cacheTags
  if (!existing) {
    // 1ª visita: emite um token novo via Set-Cookie (secure em https).
    headers['Set-Cookie'] = buildCsrfCookie(generateCsrfToken(), url.protocol === 'https:')
  }
  return new Response(htmlStream, { status, headers })
}

if (import.meta.hot) {
  import.meta.hot.accept()
}
