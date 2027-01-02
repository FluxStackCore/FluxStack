// Porta de entrada das Server Actions: origem, tipo e tamanho do corpo, e respostas.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { claimsAction, isSameOrigin, serveAction, type ActionGateOptions } from '@core/plugins/built-in/rsc/action-gate'
import { setLanguages } from '@core/utils/page-language'
import { ACTION_HEADER } from '@core/utils/rsc-action'

const opts = (over: Partial<ActionGateOptions> = {}): ActionGateOptions => ({
  maxBodyBytes: 100,
  trustProxy: false,
  allowedOrigins: [],
  ...over,
})

const SITE = { host: 'app.com', origin: 'https://app.com' }
function post(headers: Record<string, string> = {}, body: BodyInit = '[]') {
  return new Request('http://interno/blog.rsc', {
    method: 'POST',
    body,
    headers: { ...SITE, 'content-type': 'text/plain;charset=UTF-8', [ACTION_HEADER]: 'x#y', ...headers },
    ...(body instanceof ReadableStream ? { duplex: 'half' } : {}),
  } as RequestInit)
}
const ok = () => vi.fn(async (request: Request) => new Response(await request.text()))

afterEach(() => {
  vi.restoreAllMocks()
})

describe('origem', () => {
  const check = (headers: Record<string, string>, over?: Partial<ActionGateOptions>) =>
    isSameOrigin(new Request('http://interno/', { method: 'POST', headers }), opts(over))

  it.each([
    ['mesmo site', { host: 'app.com', origin: 'https://app.com' }, true],
    ['porta padrão explícita', { host: 'app.com:443', origin: 'https://app.com' }, true],
    ['outra porta', { host: 'app.com:3000', origin: 'http://app.com:3001' }, false],
    ['outro site', { host: 'app.com', origin: 'https://mau.com' }, false],
    ['subdomínio', { host: 'app.com', origin: 'https://x.app.com' }, false],
    ['nome parecido', { host: 'app.com', origin: 'https://app.com.mau.com' }, false],
    ['sem Origin', { host: 'app.com' }, false],
    ['Origin null (iframe isolado)', { host: 'app.com', origin: 'null' }, false],
    ['Origin inválido', { host: 'app.com', origin: 'app.com' }, false],
    ['navegador diz que veio de fora', { ...SITE, 'sec-fetch-site': 'cross-site' }, false],
    ['navegador diz que veio de um subdomínio', { ...SITE, 'sec-fetch-site': 'same-site' }, false],
    ['navegador confirma', { ...SITE, 'sec-fetch-site': 'same-origin' }, true],
  ])('%s → %s', (_name, headers, expected) => {
    expect(check(headers as Record<string, string>)).toBe(expected)
  })

  it('X-Forwarded-Host só vale com proxy confiável', () => {
    const forged = { host: 'app.com', 'x-forwarded-host': 'mau.com', origin: 'https://mau.com' }
    expect(check(forged)).toBe(false)
    const proxied = { host: 'interno:3000', 'x-forwarded-host': 'app.com, interno', origin: 'https://app.com' }
    expect(check(proxied)).toBe(false)
    expect(check(proxied, { trustProxy: true })).toBe(true)
  })

  it('endereço público configurado', () => {
    const headers = { host: 'interno:3000', origin: 'https://app.com' }
    expect(check(headers, { allowedOrigins: ['https://app.com'] })).toBe(true)
    expect(check(headers, { allowedOrigins: ['app.com'] })).toBe(true)
    expect(check({ ...headers, origin: 'https://mau.com' }, { allowedOrigins: ['app.com'] })).toBe(false)
  })
})

describe('serveAction', () => {
  it('entrega o corpo inteiro e nunca deixa a resposta ir para um cache', async () => {
    const run = vi.fn(
      async (request: Request) =>
        new Response(await request.text(), {
          headers: { 'Cache-Control': 'public, max-age=60', 'x-rsc-cache-tags': 'posts' },
        }),
    )
    const response = await serveAction(post({}, '["oi"]'), run, opts())
    expect(await response.text()).toBe('["oi"]')
    expect(response.headers.get('cache-control')).toBe('private, no-store')
    expect(response.headers.get('x-rsc-cache-tags')).toBeNull()
  })

  it('outra origem: 403 sem executar nem ler o corpo', async () => {
    const run = ok()
    const pull = vi.fn()
    const body = new ReadableStream({ pull }, { highWaterMark: 0 })
    const response = await serveAction(post({ origin: 'https://mau.com' }, body), run, opts())
    expect(response.status).toBe(403)
    expect(run).not.toHaveBeenCalled()
    expect(pull).not.toHaveBeenCalled()
  })

  it('a recusa sai no idioma da página de onde veio o envio', async () => {
    setLanguages(['pt-BR', 'en'])
    const refused = async (path: string) => {
      const request = new Request(`http://localhost${path}`, { method: 'POST', headers: { origin: 'https://mau.com' } })
      return (await serveAction(request, ok(), opts())).text()
    }
    expect(await refused('/blog')).toBe('Envio recusado: ele não veio deste site.')
    expect(await refused('/en/blog')).toBe('Refused: it was not sent from this site.')
    setLanguages([])
  })

  it.each(['application/json', 'application/x-www-form-urlencoded', 'text/html', 'text/plainx', ''])(
    'tipo %s: 415',
    async (type) => {
      const run = ok()
      expect((await serveAction(post({ 'content-type': type }), run, opts())).status).toBe(415)
      expect(run).not.toHaveBeenCalled()
    },
  )

  it('tamanho declarado acima do limite: 413 sem ler nada', async () => {
    const pull = vi.fn()
    const run = ok()
    const response = await serveAction(
      post({ 'content-length': '101' }, new ReadableStream({ pull }, { highWaterMark: 0 })),
      run,
      opts(),
    )
    expect(response.status).toBe(413)
    expect(pull).not.toHaveBeenCalled()
  })

  it('sem tamanho declarado (ou mentindo): para de ler ao passar do limite', async () => {
    let sent = 0
    const cancel = vi.fn()
    const run = ok()
    const endless = new ReadableStream<Uint8Array>(
      {
        pull(controller) {
          sent += 40
          controller.enqueue(new Uint8Array(40))
        },
        cancel,
      },
      { highWaterMark: 0 },
    )
    const response = await serveAction(post({}, endless), run, opts())
    expect(response.status).toBe(413)
    expect(sent).toBeLessThanOrEqual(160)
    expect(run).not.toHaveBeenCalled()
  })

  it('falha inesperada: 500 sem detalhes', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    const response = await serveAction(
      post(),
      async () => {
        throw new Error('senha=123')
      },
      opts(),
    )
    expect(response.status).toBe(500)
    expect(await response.text()).not.toContain('123')
    expect(response.headers.get('cache-control')).toBe('private, no-store')
    expect(String(log.mock.calls)).toContain('senha=123')
  })
})

describe('claimsAction', () => {
  const free = () => false
  const request = (method: string, headers: Record<string, string>) => new Request('http://x/', { method, headers })
  const FORM = { 'content-type': 'multipart/form-data; boundary=x' }

  it('chamada e formulário em endereço de página', () => {
    expect(claimsAction(request('POST', { [ACTION_HEADER]: 'a#b' }), '/blog.rsc', free)).toBe('call')
    expect(claimsAction(request('POST', FORM), '/blog', free)).toBe('form')
  })
  it('endereço com cara de arquivo, se houver página nele', () => {
    expect(claimsAction(request('POST', FORM), '/tags/next.js', free)).toBeNull()
    expect(claimsAction(request('POST', FORM), '/tags/next.js', free, true)).toBe('form')
  })
  it('o resto segue para as rotas do app', () => {
    expect(claimsAction(request('GET', FORM), '/blog', free)).toBeNull()
    expect(claimsAction(request('POST', { 'content-type': 'application/json' }), '/blog', free)).toBeNull()
    expect(claimsAction(request('POST', FORM), '/api/upload', free)).toBeNull()
    expect(claimsAction(request('POST', { [ACTION_HEADER]: 'a#b' }), '/api/upload', free)).toBeNull()
    expect(claimsAction(request('POST', FORM), '/contato', (path) => path === '/contato')).toBeNull()
  })
})
