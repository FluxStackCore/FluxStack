// Quais endereços são páginas, e a escrita única de cada um.
import { describe, expect, it } from 'vitest'
import { canonicalPath, encodeSegment, isPageRoute, mayBePage, undisguisedPath } from '@core/utils/page-route'
import { normalizeCacheKey } from '@core/plugins/built-in/rsc/cache'

describe('isPageRoute', () => {
  it('o prefixo reservado vale para o trecho inteiro, não para o começo do nome', () => {
    for (const path of ['/apicultura', '/api-docs', '/swaggerhub', '/srcs']) expect(isPageRoute(path)).toBe(true)
    for (const path of ['/api', '/api/users', '/swagger', '/swagger/json', '/@vite/client', '/src/main.tsx', '/a.png'])
      expect(isPageRoute(path)).toBe(false)
  })
  it('nome com cara de arquivo pode ser página, menos no que é reservado', () => {
    expect(mayBePage('/tags/next.js')).toBe(true)
    for (const path of ['/tags/next', '/api/dados.json', '/assets/index-abc.js', '/src/main.tsx'])
      expect(mayBePage(path)).toBe(false)
  })
})

describe('canonicalPath', () => {
  it.each([
    ['/preços', '/pre%C3%A7os'],
    ['/pre%c3%a7os', '/pre%C3%A7os'],
    ['/a%2Fb/c', '/a%2Fb/c'],
    ['/50%25', '/50%25'],
    ['/a:b@c', '/a:b@c'],
    ['/nada%', null],
    ['/%E0%A4%A', null],
  ])('%s → %s', (path, expected) => {
    expect(canonicalPath(path)).toBe(expected)
    if (expected) expect(canonicalPath(expected)).toBe(expected)
  })
  it('o atalho dos endereços comuns só vale para letra que sairia igual', () => {
    for (let code = 0x20; code < 0x7f; code++) {
      const char = String.fromCharCode(code)
      const long = char === '%' ? null : char === '/' ? '/a//b' : `/a${encodeSegment(char)}b`
      expect(canonicalPath(char === '/' ? '/a//b' : `/a${char}b`), char).toBe(long)
    }
  })
  it('todas as escritas de um endereço dão a mesma chave de cache', () => {
    const keys = ['/preços', '/pre%c3%a7os', '/pre%C3%A7os/'].map((path) => normalizeCacheKey(path).key)
    expect(new Set(keys).size).toBe(1)
    expect(normalizeCacheKey('/nada%').key).toBe('rsc:page:html:/nada%')
  })
})

describe('undisguisedPath', () => {
  it('desfaz letras escritas como código, e só elas', () => {
    expect(undisguisedPath('/%61dmin/%7Euser')).toBe('/admin/~user')
    for (const path of ['/admin', '/pre%C3%A7os', '/a%2Fb', '/a%20b', '/50%25'])
      expect(undisguisedPath(path)).toBeNull()
  })
  it('não vira endereço de outro site', () => {
    expect(undisguisedPath('//site.com/%61')).toBe('/site.com/a')
  })
})
