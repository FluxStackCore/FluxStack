/** O que o `proxy` do projeto decidiu, posto na resposta pronta: vale para página, `.rsc`, API, arquivo e erro. */
import type { RuleOutcome } from '@core/utils/request-scope'
import { changeHeaders } from './change-headers'

/** Somam ao que a resposta já traz; os outros substituem. */
const ADDED = new Set(['set-cookie', 'vary'])

/** Nenhum cache compartilhado guarda. */
const CLOSED = /\b(private|no-store)\b/i

export function applyRule(response: Response, { headers: extra, personal }: RuleOutcome): Response {
  return changeHeaders(response, (headers) => {
    const isPrivate = CLOSED.test(headers.get('cache-control') ?? '')
    extra?.forEach((value, name) => {
      if (ADDED.has(name)) headers.append(name, value)
      // O que é de uma pessoa não passa a ser guardado por causa de uma regra geral.
      else if (name !== 'cache-control' || !isPrivate) headers.set(name, value)
    })
    // Deixar passar dependeu de quem pediu: um CDN entregaria a cópia a quem a regra não deixaria.
    // `max-age` sozinho já deixa guardar, e sem header nenhum quem decide é o CDN.
    const cache = headers.get('cache-control')
    if (personal && !CLOSED.test(cache ?? '')) {
      headers.set('Cache-Control', cache === null ? 'private, no-store' : 'private, no-cache')
    }
  })
}
