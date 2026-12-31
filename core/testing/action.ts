/** Roda uma Server Action num teste, com a requisição que ela teria. O `runAction` do app, em app/server/testing.ts, usa este. */
import { openAction } from '@core/plugins/built-in/rsc/action-context'
import { isNotFound, parseRedirect } from '@core/utils/control-flow'
import { onPage, splitLanguage } from '@core/utils/page-language'

export interface TestRequest {
  /** Endereço da página de onde a ação é chamada, com o idioma, se houver: `/en/blog`. Padrão `/`. */
  url?: string
  headers?: Record<string, string>
  cookies?: Record<string, string>
  ip?: string
}

/** Como a ação terminou. Um erro comum sobe, como em qualquer função. */
export interface ActionOutcome<T> {
  /** O que ela devolveu. */
  value?: T
  /** Terminou em `redirect('/destino')`. */
  redirect?: string
  /** Terminou em `notFound()`. */
  notFound?: true
}

export async function runInAction<T>(run: () => T, request: TestRequest = {}): Promise<ActionOutcome<Awaited<T>>> {
  const { url = '/', cookies = {}, ip = '127.0.0.1' } = request
  const headers = new Headers(request.headers)
  const pairs = Object.entries(cookies).map(([name, value]) => `${name}=${encodeURIComponent(value)}`)
  if (pairs.length > 0) headers.set('cookie', pairs.join('; '))
  const address = new URL(url, 'http://localhost')
  const { lang, path } = splitLanguage(address.pathname)
  try {
    const action = openAction(new Request(address, { method: 'POST', headers }), ip)
    return { value: await action.run(() => onPage({ pathname: path, lang }, run)) }
  } catch (error) {
    const target = parseRedirect(error)
    if (target) return { redirect: target.url }
    if (isNotFound(error)) return { notFound: true }
    throw error
  }
}
