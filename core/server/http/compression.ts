/**
 * Compactação das respostas de página (HTML e `.rsc`). As da API: ./api-compression.ts. Os arquivos do build são compactados
 * uma vez, no próprio build: ver ./assets.ts.
 *
 * Com um proxy na frente não há compactação dupla: quem vê `Content-Encoding` repassa como veio.
 * Para deixar tudo com ele, HTTP_COMPRESSION=false.
 */
import { promisify } from 'util'
import { brotliCompress, brotliCompressSync, constants, createBrotliCompress, createGzip, gzip, gzipSync } from 'zlib'
import { changeHeaders } from './change-headers'

export type Encoding = 'br' | 'gzip'
const ENCODINGS: readonly Encoding[] = ['br', 'gzip']

/** Abaixo disso o ganho não paga o trabalho. */
export const MIN_BYTES = 1024
/** Acima disso, em pedaços e fora da linha principal: não segura os outros pedidos. */
export const MAX_AT_ONCE = 64 * 1024
const TEXT = /^(text\/(?!event-stream)|application\/(json|javascript|manifest\+json|xml|wasm)|image\/svg\+xml)/

export const isText = (contentType: string | null) => TEXT.test(contentType ?? '')

/** O melhor formato que o cliente aceita (`Accept-Encoding`, com os pesos `q`), entre os disponíveis. */
export function pickEncoding(accept: string | null, available: readonly Encoding[] = ENCODINGS): Encoding | null {
  if (!accept) return null
  const weights = new Map<string, number>()
  for (const part of accept.toLowerCase().split(',')) {
    const [name = '', ...params] = part.split(';').map((piece) => piece.trim())
    const q = params.find((param) => param.startsWith('q='))
    weights.set(name, q ? Number(q.slice(2)) || 0 : 1)
  }
  const weightOf = (encoding: Encoding) => weights.get(encoding) ?? weights.get('*') ?? 0
  let best: Encoding | null = null
  for (const encoding of available) if (weightOf(encoding) > (best ? weightOf(best) : 0)) best = encoding
  return best
}

/** O ETag da página, sem a marca do formato compactado nem o `W/` que o nginx põe ao compactar. */
export function plainEtag(etag: string | null): string | null {
  return etag && etag.replace(/^W\//, '').replace(/-(?:br|gzip)"$/, '"')
}

export function varyOn(headers: Headers, name: string): void {
  const current = headers.get('vary')
  if (!current) headers.set('Vary', name)
  else if (
    !current
      .toLowerCase()
      .split(',')
      .some((item) => item.trim() === name.toLowerCase())
  )
    headers.set('Vary', `${current}, ${name}`)
}

const compressors: Record<Encoding, (body: Uint8Array) => Promise<Uint8Array>> = {
  // Qualidade média: a máxima, boa para o build, custaria caro numa visita.
  br: (body) => promisify(brotliCompress)(body, { params: { [constants.BROTLI_PARAM_QUALITY]: 5 } }),
  gzip: (body) => promisify(gzip)(body),
}

/** Páginas prontas já compactadas: o ETag é o resumo do conteúdo, então serve de chave. */
const ready = new Map<string, Promise<Uint8Array>>()
const MAX_READY = 500

function keepReady(key: string, zipped: Promise<Uint8Array>): Promise<Uint8Array> {
  const oldest = ready.size >= MAX_READY ? ready.keys().next().value : undefined
  if (oldest !== undefined) ready.delete(oldest)
  zipped.catch(() => ready.delete(key))
  ready.set(key, zipped)
  return zipped
}

/** Compacta sem segurar: o que o render acabou de mandar sai na hora. */
export function compressStream(source: ReadableStream<Uint8Array>, encoding: Encoding): ReadableStream<Uint8Array> {
  const zip =
    encoding === 'gzip' ? createGzip() : createBrotliCompress({ params: { [constants.BROTLI_PARAM_QUALITY]: 4 } })
  const reader = source.getReader()
  let output: Uint8Array[] = []
  zip.on('data', (chunk: Uint8Array) => output.push(chunk))
  const step = (run: (done: () => void) => void) =>
    new Promise<void>((resolve, reject) => {
      zip.once('error', reject)
      run(() => {
        zip.off('error', reject)
        resolve()
      })
    })
  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      while (output.length === 0) {
        const { done, value } = await reader.read()
        if (done) {
          await step((finished) => {
            zip.once('end', finished)
            zip.end()
          })
          for (const chunk of output) controller.enqueue(chunk)
          controller.close()
          return
        }
        await step((written) => zip.write(value, () => zip.flush(written)))
      }
      for (const chunk of output) controller.enqueue(chunk)
      output = []
    },
    async cancel(reason) {
      zip.destroy()
      await reader.cancel(reason)
    },
  })
}

/** Página montada para uma pessoa: compactada uma vez e jogada fora. Leve, para custar menos que o render. */
const quick: Record<Encoding, (body: Uint8Array) => Uint8Array> = {
  br: (body) => brotliCompressSync(body, { params: { [constants.BROTLI_PARAM_QUALITY]: 3 } }),
  gzip: (body) => gzipSync(body, { level: 3 }),
}

/** A mesma resposta, compactada se o cliente aceita e se vale a pena. */
export async function compressResponse(request: Request, response: Response): Promise<Response> {
  if (response.headers.has('content-encoding')) return response
  if (response.status !== 304 && !isText(response.headers.get('content-type'))) return response
  const encoding = response.status === 304 ? null : pickEncoding(request.headers.get('accept-encoding'))
  const varying = changeHeaders(response, (headers) => varyOn(headers, 'Accept-Encoding'))
  if (!encoding) return varying

  const { status, statusText, headers } = varying
  const etag = headers.get('etag')
  let body: BodyInit
  if (etag) {
    const key = `${encoding}:${etag}`
    let zipped = ready.get(key)
    if (!zipped) {
      const whole = new Uint8Array(await response.arrayBuffer())
      if (whole.byteLength < MIN_BYTES) return new Response(whole, { status, statusText, headers })
      zipped = ready.get(key) ?? keepReady(key, compressors[encoding](whole))
    }
    body = (await zipped) as Uint8Array<ArrayBuffer>
    // Outro conteúdo, outro ETag: um cache no caminho não pode misturar os dois.
    headers.set('ETag', etag.replace(/"$/, `-${encoding}"`))
  } else if (headers.has('content-length')) {
    // Já terminou (ver ./ready-body.ts): de uma vez custa bem menos que aos pedaços.
    if (Number(headers.get('content-length')) < MIN_BYTES) return varying
    body = quick[encoding](new Uint8Array(await response.arrayBuffer())) as Uint8Array<ArrayBuffer>
  } else if (response.body) body = compressStream(response.body, encoding)
  else return varying
  headers.set('Content-Encoding', encoding)
  headers.delete('content-length')
  return new Response(body, { status, statusText, headers })
}

/** O pedido como o cache de página o conhece: com o ETag original no `If-None-Match`. */
export function withPlainEtag(request: Request): Request {
  const sent = request.headers.get('if-none-match')
  const plain = plainEtag(sent)
  if (!plain || plain === sent) return request
  const headers = new Headers(request.headers)
  headers.set('if-none-match', plain)
  return new Request(request, { headers })
}
