// Headers que a regra do `proxy` põe em toda resposta: o que é de uma pessoa não passa a ser guardado por um CDN.
import { describe, expect, it } from 'vitest'
import { applyRule } from '@core/server/http/rule-headers'

const rule = {
  personal: false,
  headers: new Headers({
    'Cache-Control': 'public, s-maxage=600',
    'CDN-Cache-Control': 'public, max-age=600',
    'Surrogate-Control': 'max-age=600',
    'X-Frame-Options': 'DENY',
  }),
}
const answer = (cacheControl: string) =>
  applyRule(new Response('x', { headers: { 'Cache-Control': cacheControl } }), rule)

describe('regra geral de cache', () => {
  it('não vale para a resposta de uma pessoa, nem pelos headers que só o CDN lê', () => {
    const { headers } = answer('private, no-store')
    expect(headers.get('cache-control')).toBe('private, no-store')
    expect(headers.get('cdn-cache-control')).toBeNull()
    expect(headers.get('surrogate-control')).toBeNull()
    expect(headers.get('x-frame-options')).toBe('DENY')
  })

  it('vale para a resposta igual para todos', () => {
    const { headers } = answer('public, s-maxage=60')
    expect(headers.get('cache-control')).toBe('public, s-maxage=600')
    expect(headers.get('cdn-cache-control')).toBe('public, max-age=600')
    expect(headers.get('surrogate-control')).toBe('max-age=600')
  })

  it('regra que olhou quem pediu: a resposta não vai para o CDN por nenhum dos headers', () => {
    const response = new Response('x', { headers: { 'Cache-Control': 'public, s-maxage=60' } })
    const { headers } = applyRule(response, { ...rule, personal: true })
    expect(headers.get('cache-control')).toBe('private, no-cache')
    expect(headers.get('cdn-cache-control')).toBeNull()
    expect(headers.get('surrogate-control')).toBeNull()
  })
})
