/** O que o `proxy` do projeto decidiu, posto na resposta pronta: vale para página, `.rsc`, API, arquivo e erro. */
import type { RuleOutcome } from '@core/utils/request-scope'
import { changeHeaders } from './change-headers'
import { dropCdnHeaders, isPrivate } from './shared-cache'

/** Somam ao que a resposta já traz; os outros substituem. */
const ADDED = new Set(['set-cookie', 'vary'])

export function applyRule(response: Response, { headers: extra, personal }: RuleOutcome): Response {
  return changeHeaders(response, (headers) => {
    const wasPrivate = isPrivate(headers)
    extra?.forEach((value, name) => {
      if (ADDED.has(name)) headers.append(name, value)
      // O que é de uma pessoa não passa a ser guardado por causa de uma regra geral.
      else if (name !== 'cache-control' || !wasPrivate) headers.set(name, value)
    })
    // Deixar passar dependeu de quem pediu: um CDN entregaria a cópia a quem a regra não deixaria.
    // `max-age` sozinho já deixa guardar, e sem header nenhum quem decide é o CDN.
    if (personal && !isPrivate(headers)) {
      headers.set('Cache-Control', headers.has('cache-control') ? 'private, no-cache' : 'private, no-store')
    }
    if (isPrivate(headers)) dropCdnHeaders(headers)
  })
}
