// JSON e texto das rotas da API saem compactados; segredo e stream, nunca.
import { Elysia, status } from 'elysia'
import { expect, it } from 'vitest'
import { brotliDecompressSync, gunzipSync } from 'zlib'
import { compressApiResponse } from '@core/server/http/api-compression'

const list = Array.from({ length: 200 }, (_, id) => ({ id, name: `Pessoa ${id}` }))
const text = JSON.stringify(list)
const app = new Elysia()
  .onRequest(({ set }) => {
    set.headers.Vary = 'Origin'
  })
  .mapResponse(compressApiResponse)
  .get('/api/list', () => list)
  .get('/api/huge', () => Array.from({ length: 50 }, () => list))
  .get('/api/missing', () => status(404, list))
  .get('/api/named', () => status('Not Found', list))
  .get('/api/created', ({ set }) => {
    set.status = 201
    return list
  })
  .get('/api/small', () => ({ ok: true }))
  .get('/api/auth/me', () => list)
  .get('/api/__csrf', () => list)
  .get('/api/response', () => Response.json(list))
  .get('/api/stream', function* () {
    yield text
  })
  .get('/api/cookie', ({ cookie }) => {
    if (cookie.id) cookie.id.value = '1'
    return list
  })
  .get('/api/private', ({ set }) => {
    set.headers['Cache-Control'] = 'private, no-store'
    return list
  })
  .get('/api/tagged', ({ set }) => {
    set.headers.etag = '"1"'
    return list
  })
  .get('/feed.xml', ({ set }) => {
    set.headers['content-type'] = 'application/xml'
    return '<item/>'.repeat(500)
  })

const get = (path: string, headers: Record<string, string> = {}) =>
  app.handle(new Request(`http://localhost${path}`, { headers: { 'accept-encoding': 'gzip, br', ...headers } }))
const encodingOf = async (path: string, headers?: Record<string, string>) =>
  (await get(path, headers)).headers.get('content-encoding')

it('rota que não devolve nada segue como estava', () => {
  const request = new Request('http://localhost/api/x', { headers: { 'accept-encoding': 'br' } })
  for (const response of [undefined, null, 0, false]) {
    expect(compressApiResponse({ request, set: { headers: {}, status: 204 }, response })).toBeUndefined()
  }
})

it('volta ao original, com status, tipo e Vary', async () => {
  const br = await get('/api/list')
  const body = Buffer.from(await br.arrayBuffer())
  expect(body.length).toBeLessThan(text.length / 5)
  expect(brotliDecompressSync(body).toString()).toBe(text)
  expect(br.headers.get('content-type')).toBe('application/json;charset=utf-8')
  expect(br.headers.get('vary')).toBe('Origin, Accept-Encoding')

  const gzip = await get('/api/missing', { 'accept-encoding': 'gzip' })
  expect(gzip.status).toBe(404)
  expect(gunzipSync(Buffer.from(await gzip.arrayBuffer())).toString()).toBe(text)

  const huge = await get('/api/huge')
  expect(JSON.parse(brotliDecompressSync(Buffer.from(await huge.arrayBuffer())).toString())).toHaveLength(50)
  expect(await encodingOf('/feed.xml')).toBe('br')
  expect([(await get('/api/named')).status, (await get('/api/created')).status]).toEqual([404, 201])
})

it.each([
  '/api/small',
  '/api/auth/me',
  '/api/__csrf',
  '/api/response',
  '/api/stream',
  '/api/cookie',
  '/api/private',
  '/api/tagged',
])('%s sai como veio', async (path) => expect(await encodingOf(path)).toBeNull())

it('nem para quem não aceita, pede um pedaço ou vem de outro site', async () => {
  expect(await encodingOf('/api/list', { 'accept-encoding': 'identity' })).toBeNull()
  expect(await encodingOf('/api/list', { range: 'bytes=0-9' })).toBeNull()
  expect(await encodingOf('/api/list', { 'sec-fetch-site': 'cross-site' })).toBeNull()
  expect(await encodingOf('/api/list', { 'sec-fetch-site': 'same-site' })).toBeNull()
  expect(await encodingOf('/api/list', { 'sec-fetch-site': 'same-origin' })).toBe('br')
})
