/**
 * Quem enxerga a requisição: cookies, headers, endereço e IP.
 *
 *   import { actionRequest } from '@server/action' // numa Server Action
 *   const { cookies, ip } = actionRequest()
 *   cookies.set('tema', 'escuro', { maxAge: 31536000 })
 *
 *   import { pageRequest } from '@server/page' // numa página com `export const cache = false`
 *   const { cookies, searchParams } = pageRequest()
 *
 * As outras páginas são iguais para todos e ficam em cache. O render delas, e tudo que o cache calcula
 * (`cached()`, páginas remontadas por `revalidateTag`), roda fora deste contexto: ali as duas funções e
 * `currentUser()` lançam, em vez de misturar o dado de uma pessoa ao que todos recebem.
 */
import { AsyncLocalStorage } from 'node:async_hooks'
import { outsidePage } from '@core/utils/page-language'
import { VISITOR_IP_HEADER } from '@core/utils/rsc-action'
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

/** A requisição que uma página por pessoa enxerga. Só leitura: o render pode já ter começado a enviar. */
export interface PageRequest extends Pick<ActionRequest, 'url' | 'headers' | 'ip'> {
  readonly searchParams: URLSearchParams
  readonly cookies: Pick<ActionCookies, 'get'>
}

type Current = { by: 'action' | 'page'; request: ActionRequest }

const storage = processSingleton('action-request', () => new AsyncLocalStorage<Current | undefined>())

const IN_TESTS = ' Num teste, chame a Server Action com `runAction`, de @server/testing.'

/** A requisição da ação em andamento. Lança fora de uma. */
export function actionRequest(): ActionRequest {
  const current = storage.getStore()
  if (current?.by !== 'action')
    throw new Error(
      'actionRequest() só funciona dentro de uma Server Action, não no render nem em cached().' + IN_TESTS,
    )
  return current.request
}

/** A requisição da página em render. Lança se ela não for por pessoa. */
export function pageRequest(): PageRequest {
  const current = storage.getStore()
  if (current?.by !== 'page')
    throw new Error('pageRequest() só funciona no render de uma página com `export const cache = false`.')
  const { url, headers, ip, cookies } = current.request
  return { url, headers, ip, cookies, searchParams: url.searchParams }
}

/** A requisição de quem está sendo atendido, na ação ou na página. */
export function currentRequest(): ActionRequest {
  const current = storage.getStore()
  if (!current) {
    throw new Error(
      'Sem acesso à requisição: esta página (ou cached()) é igual para todos e fica em cache. ' +
        'Para montar a página para cada pessoa, ponha nela `export const cache = false`.' +
        IN_TESTS,
    )
  }
  return current.request
}

/** Este render é de uma pessoa só: página com `cache = false`, ou uma parte pessoal. */
export const seesVisitor = (): boolean => storage.getStore()?.by === 'page'

/** Monta uma página enxergando a requisição. `url`: a da página, se não for a de quem pediu (redirect de uma ação). */
export type Visitor = <T>(render: () => T, url?: URL) => T

/** Roda sem acesso à requisição, nem ao idioma da página: tudo que pode ser guardado para outras pessoas. */
export function outsideAction<T>(run: () => T): T {
  return storage.run(undefined, () => outsidePage(run))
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
  /** Monta a página depois da ação, já com os cookies que ela gravou. */
  visitor: Visitor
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
  const readOnly = (): never => {
    throw new Error('O render não grava cookies: faça isso numa Server Action.')
  }
  return {
    run: (task) => storage.run({ by: 'action', request: current }, task),
    visitor: (render, pageUrl = url) => {
      const cookies = { get: current.cookies.get, set: readOnly, delete: readOnly }
      return storage.run({ by: 'page', request: { ...current, url: pageUrl, cookies } }, render)
    },
    setCookies() {
      answered = true
      return [...written.values()]
    },
  }
}

/** O projeto usa um `proxy` (core/server/proxy.ts)? Então a página de um redirect() é pedida, para passar por ele. */
export const requestRules = processSingleton('request-rules', () => ({ active: false }))

/** Roda enxergando o visitante, e chama `onRead` se `run` olhar quem é. */
export function watchVisitor<T>(visitor: Visitor, run: () => T, onRead: () => void): T {
  return visitor(() => {
    const request = currentRequest()
    const watched: Current = {
      by: 'page',
      get request() {
        onRead()
        return request
      },
    }
    return storage.run(watched, run)
  })
}

/** O visitante de um pedido de página. */
export function pageVisitor(request: Request): Visitor {
  const headers = new Headers(request.headers)
  const ip = headers.get(VISITOR_IP_HEADER) ?? ''
  headers.delete(VISITOR_IP_HEADER)
  return openAction(new Request(request.url, { headers }), ip).visitor
}
