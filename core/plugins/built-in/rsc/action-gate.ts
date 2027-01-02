/**
 * Porta de entrada das Server Actions — lógica pura (sem Vite/Elysia), testável.
 *
 * Toda ação é um endpoint público. Antes de qualquer código dela rodar:
 *
 * 1. O envio precisa vir do próprio site (`Origin` igual ao `Host`). Vale também para o
 *    formulário sem JavaScript, que não tem como mandar o token CSRF: o HTML é guardado
 *    em cache e igual para todos, então o token nunca vai nele. A chamada feita por
 *    JavaScript passa ainda pelo plugin CSRF.
 * 2. Só os dois formatos que o React envia são aceitos.
 * 3. O limite de tamanho é aplicado enquanto o corpo chega, não depois.
 *
 * Quem a pessoa é e o que ela pode fazer é a própria ação que decide.
 */
import { reportError } from '../../../server/monitoring/errors'
import { isPageRoute } from '../../../utils/page-route'
import { ACTION_HEADER } from '../../../utils/rsc-action'
import { actionTexts } from './action-texts'
import { serveDynamic } from './serve'

export interface ActionGateOptions {
  maxBodyBytes: number
  /** Confiar em `X-Forwarded-Host` (ver core/utils/client-ip.ts). */
  trustProxy: boolean
  /** Endereços públicos do site, para proxy que troca o `Host`. `app.com` ou `https://app.com`. */
  allowedOrigins: string[]
}

/** Executa a ação. Recebe a requisição com o corpo já lido e dentro do limite. */
export type ActionRunner = (request: Request) => Promise<Response>

/** Recusa, com um texto que pode ser mostrado a qualquer pessoa. */
export function refuse(status: number, message: string): Response {
  return new Response(message, {
    status,
    headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'private, no-store' },
  })
}

const mediaType = (request: Request) => request.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase()

/**
 * O envio é uma ação? 'call' veio do JavaScript, 'form' é um formulário comum. Rota POST
 * que o app declarou no mesmo endereço tem preferência sobre o formulário.
 */
export function claimsAction(
  request: Request,
  path: string,
  hasPostRoute: (path: string) => boolean,
  isPage = isPageRoute(path),
): 'call' | 'form' | null {
  if (request.method !== 'POST' || !isPage) return null
  if (request.headers.has(ACTION_HEADER)) return 'call'
  return mediaType(request) === 'multipart/form-data' && !hasPostRoute(path) ? 'form' : null
}

export function isSameOrigin(
  request: Request,
  { trustProxy, allowedOrigins }: Omit<ActionGateOptions, 'maxBodyBytes'>,
): boolean {
  const { headers } = request
  // Navegadores mandam `Origin` em todo POST. "null" (iframe isolado, por exemplo) não é daqui.
  const origin = headers.get('origin')
  if (!origin || !URL.canParse(origin)) return false
  const site = headers.get('sec-fetch-site')
  if (site && site !== 'same-origin') return false

  const from = new URL(origin)
  if (allowedOrigins.some((allowed) => allowed === from.host || allowed === from.origin)) return true
  const forwarded = trustProxy ? headers.get('x-forwarded-host')?.split(',')[0]?.trim() : undefined
  const host = `${from.protocol}//${forwarded || headers.get('host')}`
  return URL.canParse(host) && new URL(host).host === from.host
}

/** O corpo inteiro, ou null assim que passar do limite. */
async function readBody(request: Request, limit: number): Promise<Uint8Array<ArrayBuffer> | null> {
  if (Number(request.headers.get('content-length')) > limit) return null
  if (!request.body) return new Uint8Array()
  const reader = request.body.getReader()
  const chunks: Uint8Array[] = []
  let size = 0
  for (let next = await reader.read(); !next.done; next = await reader.read()) {
    size += next.value.byteLength
    if (size > limit) {
      void reader.cancel().catch(() => {})
      return null
    }
    chunks.push(next.value)
  }
  return Buffer.concat(chunks)
}

export async function serveAction(request: Request, run: ActionRunner, options: ActionGateOptions): Promise<Response> {
  const texts = actionTexts(request)
  if (!isSameOrigin(request, options)) return refuse(403, texts.otherSite)
  const type = mediaType(request)
  if (type !== 'multipart/form-data' && !(type === 'text/plain' && request.headers.has(ACTION_HEADER))) {
    return refuse(415, texts.format)
  }
  try {
    const body = await readBody(request, options.maxBodyBytes)
    if (!body) return refuse(413, texts.tooLarge)
    const { url, headers } = request
    return await serveDynamic(request, await run(new Request(url, { method: 'POST', headers, body })))
  } catch (error) {
    reportError(error, { source: 'action' })
    return refuse(500, texts.serverError)
  }
}
