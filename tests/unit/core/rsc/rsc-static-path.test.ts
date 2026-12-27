// staticParams → endereço, igual ao que o navegador pede.
import { describe, it, expect } from 'vitest'
import { staticPath } from '@core/plugins/built-in/rsc/static-path'

const slug = { path: '/blog/:slug', paramNames: [{ name: 'slug', catchAll: false }] }
const rest = { path: '/docs/*', paramNames: [{ name: 'rest', catchAll: true }] }

describe('staticPath', () => {
  it('monta e codifica como o navegador', () => {
    expect(staticPath(slug, { slug: 'olá mundo' })).toBe('/blog/ol%C3%A1%20mundo')
    expect(staticPath(slug, { slug: 'a:b@c' })).toBe('/blog/a:b@c')
    expect(staticPath(slug, { slug: 'a/b?c' })).toBe('/blog/a%2Fb%3Fc')
    expect(staticPath(rest, { rest: ['guia', 'início'] })).toBe('/docs/guia/in%C3%ADcio')
  })
  it('recusa parâmetro ausente, do tipo errado ou que muda de página', () => {
    expect(() => staticPath(slug, {})).toThrow(/`slug`/)
    expect(() => staticPath(slug, { slug: ['a'] })).toThrow(/`slug`/)
    expect(() => staticPath(rest, { rest: [] })).toThrow(/`rest`/)
    expect(() => staticPath(slug, { slug: '..' })).toThrow(/inválido/)
  })
})
