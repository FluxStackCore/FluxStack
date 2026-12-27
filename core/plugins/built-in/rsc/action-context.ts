/**
 * O que uma Server Action enxerga da requisição: cookies, headers, endereço e IP.
 *
 *   import { actionRequest } from '@server/action'
 *
 *   const { cookies, ip } = actionRequest()
 *   cookies.set('tema', 'escuro', { maxAge: 31536000 })
 *
 * Só existe DURANTE a ação. Página é igual para todos e fica em cache; por isso o
 * render feito depois da ação, e tudo que o cache calcula (`cached()`, páginas
 * remontadas por `revalidateTag`), roda fora deste contexto: ali `actionRequest()`
 * lança em vez de misturar o dado de uma pessoa ao que todos recebem.
 */
import { AsyncLocalStorage } from 'node:async_hooks'
import { processSingleton } from './scope'

export interface ActionCookieOptions {
  /** Segundos; sem isto, dura até fechar o navegador. */
  maxAge?: number | undefined
  /** Padrão '/'. */
  path?: string | undefined
  domain?: string | undefined
  /** Padrão true: o JavaScript da página não lê. */
  httpOnly?: boolean | undefined
  /** Padrão: true em produção. */
  secure?: boolean | undefined
  /** Padrão 'lax'. */
  sameSite?: 'strict' | 'lax' | 'none' | undefined
}

export interface ActionCookies {
  get(name: string): string | undefined
  set(name: string, value: string, options?: ActionCookieOptions): void
  delete(name: string, options?: Pick<ActionCookieOptions, 'path' | 'domain'>): void
}

export interface ActionRequest {
  /** Endereço da página de onde a ação foi chamada. */
  readonly url: URL
  readonly headers: Headers
  /** IP do cliente; headers de proxy só contam com TRUST_PROXY=true. */
  readonly ip: string
  readonly cookies: ActionCookies
}

const storage = processSingleton('action-request', () => new AsyncLocalStorage<ActionRequest | undefined>())

/** A requisição da ação em andamento. Lança fora de uma. */
export function actionRequest(): ActionRequest {
  const current = storage.getStore()
  if (!current)
    throw new Error('actionRequest() só funciona dentro de uma Server Action, não no render nem em cached().')
  return current
}

/** Roda sem acesso à requisição: tudo que pode ser guardado para outras pessoas. */
export function outsideAction<T>(run: () => T): T {
  return storage.run(undefined, run)
}

function decode(value: string): string {
  try {
    return decodeURIComponent(value)
  } catch {
    return value
  }
}

function parseCookies(header: string | null): Map<string, string> {
  const jar = new Map<string, string>()
  for (const part of header?.split(';') ?? []) {
    const cut = part.indexOf('=')
    const name = part.slice(0, cut).trim()
    if (cut > 0 && !jar.has(name))
      jar.set(
        name,
        decode(
          part
            .slice(cut + 1)
            .trim()
            .replace(/^"(.*)"$/, '$1'),
        ),
      )
  }
  return jar
}

const SAME_SITE = { strict: 'Strict', lax: 'Lax', none: 'None' } as const

function serializeCookie(name: string, value: string, options: ActionCookieOptions): string {
  const { maxAge, path = '/', domain, httpOnly = true, sameSite = 'lax' } = options
  const secure = options.secure ?? process.env.NODE_ENV === 'production'
  if (!/^[\w!#$%&'*+.^`|~-]+$/.test(name)) throw new TypeError(`Nome de cookie inválido: ${JSON.stringify(name)}`)
  // biome-ignore lint/suspicious/noControlCharactersInRegex: quebra de linha ou `;` criaria outro header ou atributo
  if (/[;\x00-\x1f\x7f]/.test(path + (domain ?? ''))) throw new TypeError('Path ou domínio de cookie inválido')
  return [
    `${name}=${encodeURIComponent(value)}`,
    `Path=${path}`,
    `SameSite=${SAME_SITE[sameSite]}`,
    ...(maxAge === undefined ? [] : [`Max-Age=${Math.floor(maxAge)}`]),
    ...(domain ? [`Domain=${domain}`] : []),
    ...(httpOnly ? ['HttpOnly'] : []),
    ...(secure ? ['Secure'] : []),
  ].join('; ')
}

export interface OpenAction {
  /** Executa com `actionRequest()` disponível. */
  run<T>(task: () => T): T
  /** Encerra a ação e devolve os `Set-Cookie`. Gravar depois disto é erro. */
  setCookies(): string[]
}

export function openAction(request: Request, ip: string): OpenAction {
  const url = new URL(request.url)
  url.pathname = url.pathname.replace(/\.rsc$/, '') || '/'
  const jar = parseCookies(request.headers.get('cookie'))
  const written = new Map<string, string>()
  let answered = false

  const write = (name: string, value: string, options: ActionCookieOptions) => {
    if (answered) throw new Error(`Cookie '${name}': a resposta da ação já foi enviada. Faltou um await?`)
    written.set([name, options.path, options.domain].join('\0'), serializeCookie(name, value, options))
  }
  const current: ActionRequest = {
    url,
    headers: new Headers(request.headers),
    ip,
    cookies: {
      get: (name) => jar.get(name),
      set(name, value, options = {}) {
        write(name, value, options)
        jar.set(name, value)
      },
      delete(name, options = {}) {
        write(name, '', { ...options, maxAge: 0 })
        jar.delete(name)
      },
    },
  }
  return {
    run: (task) => storage.run(current, task),
    setCookies() {
      answered = true
      return [...written.values()]
    },
  }
}
