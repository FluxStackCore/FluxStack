// Compactação das respostas: páginas (inteiras e enviadas aos poucos) e arquivos do build.
import { afterAll, describe, expect, it, vi } from 'vitest'
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { brotliDecompressSync, gunzipSync } from 'zlib'
import { compressResponse, pickEncoding, plainEtag } from '@core/server/http/compression'
import { takeReady } from '@core/server/http/ready-body'
import { compressFiles, createAssetServer, saveHashedList } from '@core/server/http/assets'

const req = (headers: Record<string, string> = {}) => new Request('http://localhost/', { headers })
const PAGE = `<html>${'<p>olá, mundo</p>'.repeat(200)}</html>`
const page = (headers: Record<string, string> = {}) =>
  new Response(PAGE, {
    headers: { 'Content-Type': 'text/html;charset=utf-8', ETag: '"abc"', Vary: 'Cookie', ...headers },
  })
const bytes = async (response: Response) => Buffer.from(await response.arrayBuffer())

describe('pickEncoding', () => {
  it.each([
    ['gzip, deflate, br', 'br'],
    ['gzip', 'gzip'],
    ['br;q=0, gzip', 'gzip'],
    ['gzip;q=1, br;q=0.5', 'gzip'],
    ['*', 'br'],
    ['identity', null],
    ['gzip;q=0', null],
    ['', null],
  ])('%s → %s', (accept, wanted) => {
    expect(pickEncoding(accept)).toBe(wanted)
  })
  it('só o que existe', () => {
    expect(pickEncoding('br, gzip', ['gzip'])).toBe('gzip')
  })
})

describe('compressResponse', () => {
  it('br e gzip voltam ao original, com ETag próprio e Vary', async () => {
    for (const [accept, unpack] of [
      ['br', brotliDecompressSync],
      ['gzip', gunzipSync],
    ] as const) {
      const response = await compressResponse(req({ 'accept-encoding': accept }), page())
      expect(response.headers.get('content-encoding')).toBe(accept)
      expect(response.headers.get('etag')).toBe(`"abc-${accept}"`)
      expect(response.headers.get('vary')).toBe('Cookie, Accept-Encoding')
      const body = await bytes(response)
      expect(body.length).toBeLessThan(PAGE.length / 5)
      expect(unpack(body).toString()).toBe(PAGE)
    }
  })
  it('página guardada já compactada: a segunda visita nem lê o HTML', async () => {
    const accept = req({ 'accept-encoding': 'br' })
    const first = await compressResponse(accept, page({ ETag: '"repetida"' }))
    const again = page({ ETag: '"repetida"' })
    const second = await compressResponse(accept, again)
    expect(again.bodyUsed).toBe(false)
    expect(await bytes(second)).toEqual(await bytes(first))
  })
  it('quem não aceita recebe normal, mas o cache no caminho sabe que varia', async () => {
    const response = await compressResponse(req(), page())
    expect(response.headers.get('content-encoding')).toBeNull()
    expect(response.headers.get('etag')).toBe('"abc"')
    expect(response.headers.get('vary')).toBe('Cookie, Accept-Encoding')
    expect(await response.text()).toBe(PAGE)
  })
  it('não mexe no que já vem compactado, em imagem, em 304 nem no que é pequeno', async () => {
    const accept = req({ 'accept-encoding': 'br' })
    const ready = page({ 'Content-Encoding': 'gzip' })
    expect(await compressResponse(accept, ready)).toBe(ready)
    const picture = new Response(PAGE, { headers: { 'Content-Type': 'image/png' } })
    expect(await compressResponse(accept, picture)).toBe(picture)
    const unchanged = await compressResponse(accept, new Response(null, { status: 304, headers: { ETag: '"abc"' } }))
    expect(unchanged.status).toBe(304)
    expect(unchanged.headers.get('content-encoding')).toBeNull()
    const small = await compressResponse(
      accept,
      new Response('oi', { headers: { 'Content-Type': 'text/html', ETag: '"x"' } }),
    )
    expect(small.headers.get('content-encoding')).toBeNull()
    expect(await small.text()).toBe('oi')
  })
  it('guarda status, cookies e as regras de cache', async () => {
    const response = await compressResponse(
      req({ 'accept-encoding': 'gzip' }),
      new Response(PAGE, {
        status: 404,
        headers: { 'Content-Type': 'text/html', 'Set-Cookie': 'a=1', 'Cache-Control': 'private, no-store' },
      }),
    )
    expect(response.status).toBe(404)
    expect(response.headers.get('set-cookie')).toBe('a=1')
    expect(response.headers.get('cache-control')).toBe('private, no-store')
    expect(gunzipSync(await bytes(response)).toString()).toBe(PAGE)
  })
  it.each(['gzip', 'br'])('%s: a página enviada aos poucos continua chegando aos poucos', async (accept) => {
    let send!: ReadableStreamDefaultController<Uint8Array>
    const source = new ReadableStream<Uint8Array>({ start: (controller) => void (send = controller) })
    const response = await compressResponse(
      req({ 'accept-encoding': accept }),
      new Response(source, { headers: { 'Content-Type': 'text/html' } }),
    )
    const reader = response.body!.getReader()
    send.enqueue(new TextEncoder().encode('<h1>começo</h1>'))
    const first = await reader.read() // sem o resto da página: se segurasse, ficaria preso aqui
    expect(first.value!.length).toBeGreaterThan(0)
    send.enqueue(new TextEncoder().encode('<p>fim</p>'))
    send.close()
    const parts = [first.value!]
    for (let part = await reader.read(); !part.done; part = await reader.read()) parts.push(part.value)
    const unpack = accept === 'br' ? brotliDecompressSync : gunzipSync
    expect(unpack(Buffer.concat(parts)).toString()).toBe('<h1>começo</h1><p>fim</p>')
  })
  it.each(['gzip', 'br'])('%s: a página que já terminou sai de uma vez', async (accept) => {
    const response = await compressResponse(
      req({ 'accept-encoding': accept }),
      new Response(PAGE, {
        headers: { 'Content-Type': 'text/html', 'Content-Length': String(Buffer.byteLength(PAGE)) },
      }),
    )
    expect(response.headers.get('content-length')).toBeNull() // seria o tamanho de antes
    const { value } = await response.body!.getReader().read() // aos pedaços, o primeiro não traria tudo
    expect((accept === 'br' ? brotliDecompressSync : gunzipSync)(value!).toString()).toBe(PAGE)
  })
  it('quem fecha a página no meio cancela o render', async () => {
    let cancelled = false
    const source = new ReadableStream<Uint8Array>({
      pull: (controller) => controller.enqueue(new TextEncoder().encode('x'.repeat(100))),
      cancel: () => void (cancelled = true),
    })
    const response = await compressResponse(
      req({ 'accept-encoding': 'gzip' }),
      new Response(source, { headers: { 'Content-Type': 'text/html' } }),
    )
    const reader = response.body!.getReader()
    await reader.read()
    await reader.cancel()
    expect(cancelled).toBe(true)
  })
})

describe('takeReady', () => {
  const text = (value: string) => new TextEncoder().encode(value)

  it('o que já terminou vem inteiro', async () => {
    const source = new ReadableStream<Uint8Array>({
      start(controller) {
        for (const part of ['começo', ' e fim']) controller.enqueue(text(part))
        controller.close()
      },
    })
    expect(Buffer.from((await takeReady(source)) as Uint8Array).toString()).toBe('começo e fim')
  })
  it('o que não terminou volta como stream sem esperar, com o que já saiu e com o erro que vier', async () => {
    let send!: ReadableStreamDefaultController<Uint8Array>
    const source = new ReadableStream<Uint8Array>({ start: (controller) => void (send = controller) })
    send.enqueue(text('começo'))
    const reader = ((await takeReady(source)) as ReadableStream<Uint8Array>).getReader()
    expect(Buffer.from((await reader.read()).value!).toString()).toBe('começo')
    send.error(new Error('caiu'))
    await expect(reader.read()).rejects.toThrow('caiu')
  })
  it('página grande vai aos pedaços, e fechar no meio cancela o render', async () => {
    let cancelled = false
    const source = new ReadableStream<Uint8Array>({
      pull: (controller) => controller.enqueue(text('x'.repeat(1000))), // nunca termina
      cancel: () => void (cancelled = true),
    })
    const rest = (await takeReady(source)) as ReadableStream<Uint8Array>
    expect(rest).toBeInstanceOf(ReadableStream)
    await rest.cancel()
    expect(cancelled).toBe(true)
  })
})

describe('plainEtag', () => {
  it('reconhece a nossa versão compactada e a que o nginx enfraquece', () => {
    expect(plainEtag('"abc-br"')).toBe('"abc"')
    expect(plainEtag('"abc-gzip"')).toBe('"abc"')
    expect(plainEtag('W/"abc"')).toBe('"abc"')
    expect(plainEtag('W/"abc-br"')).toBe('"abc"')
    expect(plainEtag('"abc"')).toBe('"abc"')
    expect(plainEtag(null)).toBeNull()
  })
})

describe('arquivos do build', () => {
  // O Vitest roda no Node; em produção quem abre o arquivo é o Bun.
  const type = (path: string) => (path.endsWith('.js') ? 'text/javascript;charset=utf-8' : 'application/octet-stream')
  vi.stubGlobal('Bun', { file: (path: string) => new Blob([readFileSync(path)], { type: type(path) }) })
  const dir = mkdtempSync(join(tmpdir(), 'fluxstack-assets-'))
  const JS = `console.log(${JSON.stringify('a'.repeat(5000))})`
  mkdirSync(join(dir, 'assets'))
  writeFileSync(join(dir, 'assets', 'index-BKtMKane.js'), JS)
  writeFileSync(join(dir, 'assets', 'foto-CxLItRd5.png'), Buffer.alloc(3000))
  writeFileSync(join(dir, 'favicon.svg'), `<svg>${' '.repeat(3000)}</svg>`)
  writeFileSync(join(dir, 'mini.css'), 'a{}')
  writeFileSync(join(dir, 'ação 100%.png'), 'x')
  // Vindo de app/client/public/assets: o nome parece ter código, mas o arquivo pode ser trocado
  writeFileSync(join(dir, 'assets', 'foto-principal.jpg'), 'x')
  saveHashedList(dir, ['assets/index-BKtMKane.js', 'assets/foto-CxLItRd5.png', 'assets/sem-nome.js', 'index.html'])
  afterAll(() => {
    vi.unstubAllGlobals()
    rmSync(dir, { recursive: true, force: true })
    rmSync(`${dir}.hashed.json`)
  })

  it('o build grava .br e .gz só do que é texto e encolhe', async () => {
    expect(await compressFiles(dir)).toMatchObject({ files: 2 })
    expect(await compressFiles(dir)).toMatchObject({ files: 2 }) // de novo, sem compactar os compactados
  })
  it('nome com código: compactado e guardado por um ano', async () => {
    const serve = createAssetServer(dir)
    const response = serve(req({ 'accept-encoding': 'gzip, br' }), '/assets/index-BKtMKane.js')!
    expect(response.headers.get('content-encoding')).toBe('br')
    expect(response.headers.get('content-type')).toMatch(/javascript/)
    expect(response.headers.get('cache-control')).toBe('public, max-age=31536000, immutable')
    expect(response.headers.get('vary')).toBe('Accept-Encoding')
    expect(brotliDecompressSync(await bytes(response)).toString()).toBe(JS)
    expect(await serve(req(), '/assets/index-BKtMKane.js')!.text()).toBe(JS)
  })
  it('um ano só para o que o build gerou; sem a lista dele, uma hora', () => {
    const cacheOf = (path: string, from = dir) => createAssetServer(from)(req(), path)!.headers.get('cache-control')
    expect(cacheOf('/assets/foto-principal.jpg')).toBe('public, max-age=3600')
    const copy = `${dir}-sem-lista`
    cpSync(dir, copy, { recursive: true })
    expect(cacheOf('/assets/index-BKtMKane.js', copy)).toBe('public, max-age=3600')
    rmSync(copy, { recursive: true })
  })
  it('sem código no nome: prazo curto, e 304 se não mudou', () => {
    const serve = createAssetServer(dir)
    const response = serve(req({ 'accept-encoding': 'gzip' }), '/favicon.svg')!
    expect(response.headers.get('cache-control')).toBe('public, max-age=3600')
    const etag = response.headers.get('etag')!
    const again = serve(req({ 'accept-encoding': 'gzip', 'if-none-match': etag }), '/favicon.svg')!
    expect(again.status).toBe(304)
    expect(serve(req({ 'if-none-match': '"outro"' }), '/favicon.svg')!.status).toBe(200)
    // o nginx que compacta por conta própria enfraquece o ETag
    const plain = serve(req(), '/favicon.svg')!.headers.get('etag')
    expect(serve(req({ 'if-none-match': `W/${plain}` }), '/favicon.svg')!.status).toBe(304)
  })
  it('imagem sai como é; opção desligada também', () => {
    const picture = createAssetServer(dir)(req({ 'accept-encoding': 'br' }), '/assets/foto-CxLItRd5.png')!
    expect(picture.headers.get('content-encoding')).toBeNull()
    expect(picture.headers.get('cache-control')).toContain('immutable')
    const off = createAssetServer(dir, { compress: false })(
      req({ 'accept-encoding': 'br' }),
      '/assets/index-BKtMKane.js',
    )!
    expect(off.headers.get('content-encoding')).toBeNull()
    expect(off.headers.get('cache-control')).toContain('immutable')
  })
  it('pedido de um trecho vale para o arquivo como ele é, não para a versão compactada', () => {
    const headers = { 'accept-encoding': 'br', range: 'bytes=0-99' }
    const part = createAssetServer(dir)(req(headers), '/assets/index-BKtMKane.js')!
    expect(part.headers.get('content-encoding')).toBeNull()
    expect(part.headers.get('etag')).not.toContain('-br')
  })
  it('nome com espaço, acento ou %', () => {
    const serve = createAssetServer(dir)
    expect(serve(req(), `/${encodeURIComponent('ação 100%.png')}`)?.status).toBe(200)
    for (const path of ['/a%C3%A7%C3%A3o%20100%.png', '/a%25C3%25A7.png', '/%2e%2e/package.json', '/mini.css%00'])
      expect(serve(req(), path), path).toBeUndefined()
  })
  it('só entrega o que está na pasta', () => {
    const serve = createAssetServer(dir)
    for (const path of [
      '/',
      '/assets',
      '/nada.js',
      '/../package.json',
      '/..\\package.json',
      '/assets/index-BKtMKane.js.br',
      '/constructor',
    ])
      expect(serve(req(), path)).toBeUndefined()
    expect(createAssetServer(join(dir, 'nao-existe'))(req(), '/x.js')).toBeUndefined()
  })
})
