import { expect, it } from 'vitest'
import { keepCookiePrivate } from '@core/server/http/cookie-cache'
import { applyRule } from '@core/server/http/rule-headers'

const after = (cacheControl: string | null, personal: boolean, headers?: Headers) =>
  applyRule(new Response('x', cacheControl === null ? {} : { headers: { 'cache-control': cacheControl } }), {
    personal,
    headers,
  }).headers.get('cache-control')

it('a regra olhou quem pediu: nenhum cache compartilhado guarda a resposta, diga a rota o que disser', () => {
  expect(after(null, true)).toBe('private, no-store')
  for (const value of [
    'public, max-age=300',
    'max-age=300',
    's-maxage=60',
    'must-revalidate, max-age=60',
    'no-cache',
  ]) {
    expect(after(value, true), value).toBe('private, no-cache')
  }
  // Também o que a própria regra pôs.
  expect(after(null, true, new Headers({ 'cache-control': 's-maxage=60' }))).toBe('private, no-cache')
})

it('o que a rota já fechou fica como está, e sem olhar quem pediu nada muda', () => {
  for (const value of ['private, max-age=60', 'no-store', 'no-cache, no-store, no-transform']) {
    expect(after(value, true), value).toBe(value)
  }
  for (const value of [null, 'max-age=300', 'public, max-age=300']) expect(after(value, false)).toBe(value)
})

/** Um CDN os põe acima do `Cache-Control` (RFC 9213). */
const FOR_CDN = {
  'CDN-Cache-Control': 'public, max-age=600',
  'Cloudflare-CDN-Cache-Control': 'max-age=600',
  'Vercel-CDN-Cache-Control': 'max-age=600',
  'Surrogate-Control': 'max-age=600',
  'X-Accel-Expires': '600',
}
const left = (response: Response) => [...response.headers.keys()].filter((name) => /cdn|surrogate|accel-exp/.test(name))

it('resposta privada não leva header que mande o CDN guardar, venha ele da regra ou da rota', () => {
  const privately = { 'cache-control': 'private, no-store' }
  const fromRule = { personal: false, headers: new Headers(FOR_CDN) }
  expect(left(applyRule(new Response('x', { headers: privately }), fromRule))).toEqual([])
  expect(left(applyRule(new Response('x', { headers: { ...privately, ...FOR_CDN } }), { personal: false }))).toEqual([])
  // Privada só porque a regra olhou quem pediu.
  expect(left(applyRule(new Response('x', { headers: FOR_CDN }), { personal: true }))).toEqual([])
  expect(left(applyRule(new Response('x', { headers: { 'cache-control': 'max-age=60' } }), fromRule))).toHaveLength(5)
})

it('página com cookie, ou privada, também não, mesmo sem regra no projeto', () => {
  const page = (headers: Record<string, string>) =>
    keepCookiePrivate(new Response('x', { headers: { 'content-type': 'text/html', ...FOR_CDN, ...headers } }))
  for (const cache of ['public, s-maxage=60', 's-maxage=60', 'private, no-cache', 'no-store', '']) {
    const response = page({ 'set-cookie': 'sessao=ana', ...(cache && { 'cache-control': cache }) })
    expect(left(response), cache).toEqual([])
    expect(response.headers.get('cache-control'), cache).toMatch(/private|no-store/)
  }
  expect(left(page({ 'cache-control': 'private, no-store' }))).toEqual([])
  expect(left(page({ 'cache-control': 'public, s-maxage=60' }))).toHaveLength(5)
})
