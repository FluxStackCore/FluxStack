/**
 * `Set-Cookie` nunca sai com `Cache-Control: public` numa página: um CDN guardaria o cookie de uma pessoa
 * e o entregaria às outras. Quem serve a página já cuida do cookie CSRF (ver plugins/built-in/rsc/serve.ts);
 * isto vale para o cookie que outro código pôs na resposta depois, como uma sessão renovada em todo pedido.
 */
import { changeHeaders } from './change-headers'

const PAGE = /^text\/(html|x-component)\b/i
const PRIVATE = 'private, no-store'

export function keepCookiePrivate(response: Response): Response {
  const { headers } = response
  if (!headers.has('set-cookie') || !PAGE.test(headers.get('content-type') ?? '')) return response
  if (!/\bpublic\b/i.test(headers.get('cache-control') ?? '')) return response
  return changeHeaders(response, (own) => own.set('Cache-Control', PRIVATE))
}
