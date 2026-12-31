import { expect, it } from 'vitest'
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
