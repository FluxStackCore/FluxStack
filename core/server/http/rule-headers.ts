/** O que o `proxy` do projeto decidiu, posto na resposta pronta: vale para página, `.rsc`, API, arquivo e erro. */
import type { RuleOutcome } from '@core/utils/request-scope'
import { changeHeaders } from './change-headers'

/** Somam ao que a resposta já traz; os outros substituem. */
const ADDED = new Set(['set-cookie', 'vary'])

/**
 * Dizem a um cache se pode guardar. Os de nome próprio (`CDN-Cache-Control`, `Surrogate-Control`,
 * `Cloudflare-CDN-Cache-Control`) valem mais que o `Cache-Control` para o CDN que os lê.
 */
const isCacheRule = (name: string) => name.endsWith('cache-control') || name === 'surrogate-control'

export function applyRule(response: Response, { headers: extra, personal }: RuleOutcome): Response {
  return changeHeaders(response, (headers) => {
    const isPrivate = /\b(private|no-store)\b/i.test(headers.get('cache-control') ?? '')
    extra?.forEach((value, name) => {
      if (ADDED.has(name)) headers.append(name, value)
      // O que é de uma pessoa não passa a ser guardado por causa de uma regra geral.
      else if (!isCacheRule(name) || !isPrivate) headers.set(name, value)
    })
    // Deixar passar dependeu de quem pediu: um CDN entregaria a cópia a quem a regra não deixaria.
    if (personal && /\bpublic\b/i.test(headers.get('cache-control') ?? '')) {
      headers.set('Cache-Control', 'private, no-cache')
      for (const name of [...headers.keys()]) if (isCacheRule(name) && name !== 'cache-control') headers.delete(name)
    }
  })
}
