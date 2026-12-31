// notFound() e redirect(): interrompem o render de um server component.
//
//   const post = await db.posts.find(slug)
//   if (!post) notFound()               // mostra o `_not-found.tsx` mais próximo
//   if (post.moved) redirect(post.url)  // 307 por padrão; permanente: redirect(url, 308)
//
// São erros com um `digest` conhecido, a única parte de um erro que o React leva
// do servidor ao navegador em produção. Não os engula num try/catch da página.

import type { Href } from './href'

const NOT_FOUND = 'FLUX_NOT_FOUND'
const REDIRECT = 'FLUX_REDIRECT'

export type RedirectStatus = 301 | 302 | 303 | 307 | 308

function controlError(message: string, digest: string): Error {
  return Object.assign(new Error(message), { digest })
}

export function notFoundError(): Error {
  return controlError('notFound()', NOT_FOUND)
}

export function notFound(): never {
  throw notFoundError()
}

export function redirect(url: Href, status: RedirectStatus = 307): never {
  // Destino vindo de fora (?next=...) não pode virar `javascript:` no navegador.
  if (!/^https?:$/.test(new URL(url, 'http://localhost').protocol)) {
    throw new Error('redirect(): só aceita endereços http(s)')
  }
  throw controlError('redirect()', `${REDIRECT};${status};${url}`)
}

export function errorDigest(error: unknown): string | undefined {
  if (typeof error !== 'object' || error === null || !('digest' in error)) return undefined
  return typeof error.digest === 'string' && error.digest ? error.digest : undefined
}

export function isNotFound(error: unknown): boolean {
  return errorDigest(error) === NOT_FOUND
}

export function parseRedirect(error: unknown): { url: string; status: number } | null {
  const digest = errorDigest(error)
  if (!digest?.startsWith(`${REDIRECT};`)) return null
  const [, status, ...url] = digest.split(';')
  return { url: url.join(';'), status: Number(status) }
}

/** Fluxo normal da página, não uma falha a registrar no log. */
export function isControlFlow(error: unknown): boolean {
  return isNotFound(error) || parseRedirect(error) !== null
}
