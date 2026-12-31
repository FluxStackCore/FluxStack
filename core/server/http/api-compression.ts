/**
 * Compactação do que as rotas da API devolvem: objetos, listas e textos, que o Elysia ainda ia
 * transformar em corpo. Uma `Response` montada pela rota sai como veio: pode ser um stream.
 *
 * Compactar um segredo junto de texto escolhido por outro site deixa adivinhar o segredo pelo
 * tamanho da resposta (BREACH). Por isso saem inteiros:
 *   - pedidos que partem de outro site (`Sec-Fetch-Site`), que é de onde o ataque vem;
 *   - login, bilhete do Live, token CSRF e toda resposta que grava cookie;
 *   - o que a rota marcar com `Cache-Control: no-store` ou `no-transform`.
 */
import { brotliCompressSync, constants, gzipSync } from 'zlib'
import { ElysiaCustomStatusResponse, type Context } from 'elysia'
import { MIN_BYTES, compressStream, isText, pickEncoding, varyOn, type Encoding } from './compression'

/** Acima disso, em pedaços e fora da linha principal: não segura os outros pedidos. */
const MAX_AT_ONCE = 64 * 1024
const SECRET = /^[^?]*\/api\/(?:auth\/|__csrf)/

// Leve de propósito: custa cerca de 20 µs numa lista de 6 KB e já tira quase 90%.
const compressors: Record<Encoding, (body: string) => Uint8Array> = {
  br: (body) => brotliCompressSync(body, { params: { [constants.BROTLI_PARAM_QUALITY]: 1 } }),
  gzip: (body) => gzipSync(body, { level: 1 }),
}

/** O corpo que o Elysia escreveria, ou null se quem escreve é outro (Response, arquivo, stream...). */
function bodyOf(value: unknown): { text: string; type: string } | null {
  // `status(404, corpo)`: o corpo vem embrulhado.
  if (value instanceof ElysiaCustomStatusResponse) return bodyOf(value.response)
  if (typeof value === 'string') return { text: value, type: 'text/plain;charset=utf-8' }
  // Sem `return` na rota, `value` é undefined: não há corpo.
  if (value === undefined || value === null) return null
  const plain = Array.isArray(value) || Object.getPrototypeOf(value) === Object.prototype
  return plain ? { text: JSON.stringify(value), type: 'application/json;charset=utf-8' } : null
}

type SetHeaders = Record<string, string | undefined>

function mayCompress({ headers, url }: Request, set: Context['set'], own: SetHeaders): boolean {
  const from = headers.get('sec-fetch-site')
  if ((from && from !== 'same-origin' && from !== 'none') || headers.has('range') || SECRET.test(url)) return false
  if (own['set-cookie'] || Object.keys(set.cookie ?? {}).length > 0) return false
  // Com ETag, a rota compara sozinha o `If-None-Match`: outro corpo pediria outro ETag.
  return !own['content-encoding'] && !own.etag && !/no-store|no-transform/.test(own['cache-control'] ?? '')
}

/** Hook `mapResponse` do Elysia: devolve a resposta compactada, ou nada para seguir como estava. */
export function compressApiResponse(context: {
  request: Request
  set: Context['set']
  response?: unknown
}): Response | undefined {
  const { request, set, response } = context
  const accept = request.headers.get('accept-encoding')
  const body = accept ? bodyOf(response) : null
  if (!body || body.text.length < MIN_BYTES) return undefined
  const own: SetHeaders = {}
  for (const name in set.headers) own[name.toLowerCase()] = String(set.headers[name])
  const encoding = pickEncoding(accept)
  const type = own['content-type'] ?? body.type
  if (!encoding || !isText(type) || !mayCompress(request, set, own)) return undefined

  const headers = new Headers({ 'Content-Type': type, 'Content-Encoding': encoding })
  if (own.vary) headers.set('Vary', own.vary)
  varyOn(headers, 'Accept-Encoding')
  // O `set.status` o próprio Elysia aplica; o de `status()` vem no valor.
  const status = response instanceof ElysiaCustomStatusResponse ? Number(response.code) : 200
  const zipped =
    body.text.length <= MAX_AT_ONCE
      ? compressors[encoding](body.text)
      : compressStream(new Blob([body.text]).stream(), encoding)
  return new Response(zipped as BodyInit, { status, headers })
}
