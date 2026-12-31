/**
 * `Set-Cookie` nunca sai numa página que um cache compartilhado possa guardar: um CDN guardaria o cookie de uma pessoa
 * e o entregaria às outras. Quem serve a página já cuida do cookie CSRF (ver plugins/built-in/rsc/serve.ts);
 * isto vale para o cookie que outro código pôs na resposta depois, como uma sessão renovada em todo pedido.
 */
import { changeHeaders } from './change-headers'
import { dropCdnHeaders, hasCdnHeaders, isPrivate } from './shared-cache'

const PAGE = /^text\/(html|x-component)\b/i
const PRIVATE = 'private, no-store'

export function keepCookiePrivate(response: Response): Response {
  const { headers } = response
  if (!PAGE.test(headers.get('content-type') ?? '')) return response
  const open = headers.has('set-cookie') && !isPrivate(headers)
  // Uma página privada com um header só para o CDN seria guardada do mesmo jeito.
  if (!open && !(isPrivate(headers) && hasCdnHeaders(headers))) return response
  return changeHeaders(response, (own) => {
    if (open) own.set('Cache-Control', PRIVATE)
    dropCdnHeaders(own)
  })
}
