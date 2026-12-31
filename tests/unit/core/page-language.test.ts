// Endereços por idioma e a escolha de quem abre o site pela primeira vez.
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  currentPage,
  everyLanguage,
  localPath,
  onPage,
  preferredHome,
  setLanguages,
  setPages,
  splitLanguage,
} from '@core/utils/page-language'
import { outsideAction } from '@core/plugins/built-in/rsc/action-context'
import { MemoryPageStore, normalizeCacheKey } from '@core/plugins/built-in/rsc/cache'
import { PageCacheRegistry } from '@core/plugins/built-in/rsc/revalidate'

beforeEach(() => setLanguages(['pt-BR', 'en', 'es']))
afterEach(() => setLanguages([]))

describe('endereços', () => {
  it('o idioma padrão não tem prefixo; ida e volta', () => {
    for (const [path, en] of [
      ['/', '/en'],
      ['/sobre', '/en/sobre'],
      ['/?q=1', '/en?q=1'],
      ['/blog/ola?p=2#fim', '/en/blog/ola?p=2#fim'],
    ] as const) {
      expect(localPath(path, 'en')).toBe(en)
      expect(localPath(en, 'es')).toBe(en.replace('/en', '/es')) // já tinha idioma: troca
      expect(localPath(en, 'pt-BR')).toBe(path)
      expect(splitLanguage(en)).toEqual({ lang: 'en', path })
    }
    expect(splitLanguage('/en/')).toEqual({ lang: 'en', path: '/' })
    expect(splitLanguage('/english')).toEqual({ lang: 'pt-BR', path: '/english' })
  })

  it('página com cara de arquivo tem idioma; arquivo de verdade, não', () => {
    setPages((path) => path === '/tags/next.js')
    expect(localPath('/tags/next.js', 'en')).toBe('/en/tags/next.js')
    expect(localPath('/en/tags/next.js', 'pt-BR')).toBe('/tags/next.js')
    expect(everyLanguage('/tags/next.js')).toEqual(['/tags/next.js', '/en/tags/next.js', '/es/tags/next.js'])
    expect(localPath('/logo.svg', 'en')).toBe('/logo.svg')
  })

  it('o que não é página daqui fica como está', () => {
    for (const path of ['https://a.com/x', '//a.com', '#fim', '/api/users', '/logo.svg', 'sobre'])
      expect(localPath(path, 'en')).toBe(path)
  })

  it('site de um idioma só: nada muda', () => {
    setLanguages([])
    expect(splitLanguage('/en/sobre')).toEqual({ lang: undefined, path: '/en/sobre' })
    expect(everyLanguage('/sobre')).toEqual(['/sobre'])
    expect(localPath('/sobre', undefined)).toBe('/sobre')
    expect(preferredHome(new Headers({ 'accept-language': 'en' }))).toBeNull()
  })
})

describe('idioma do navegador, só em `/`', () => {
  const home = (headers: Record<string, string>) => preferredHome(new Headers(headers))

  it.each([
    ['en-US,en;q=0.9', '/en'],
    ['pt-PT,pt;q=0.9,en;q=0.8', null],
    ['fr,es-AR;q=0.8,en;q=0.9', '/en'],
    ['en;q=0,es', '/es'],
    ['fr', null],
    ['*', null],
    ['', null],
  ])('%s → %s', (accept, expected) => expect(home({ 'accept-language': accept })).toBe(expected))

  it('quem escolheu no site manda no navegador; quem veio de uma página daqui fica onde pediu', () => {
    expect(home({ 'accept-language': 'en', cookie: 'a=1; fluxstack_lang=pt-BR' })).toBeNull()
    expect(home({ 'accept-language': 'pt', cookie: 'fluxstack_lang=es' })).toBe('/es')
    expect(home({ 'accept-language': 'en', cookie: 'fluxstack_lang=xx' })).toBe('/en')
    expect(home({ 'accept-language': 'en', 'sec-fetch-site': 'same-origin' })).toBeNull()
  })
})

it('o idioma da página não entra no que o cache divide entre todos', () => {
  onPage({ lang: 'en', pathname: '/sobre' }, () => {
    expect(currentPage()).toEqual({ lang: 'en', pathname: '/sobre' })
    outsideAction(() => expect(() => currentPage()).toThrow(/passe o idioma/))
  })
})

it('revalidatePath vale para a página em todos os idiomas', async () => {
  const store = new MemoryPageStore()
  const registry = new PageCacheRegistry()
  registry.configure({ store: () => store })
  const addresses = ['/sobre', '/en/sobre', '/es/sobre', '/en']
  const keys = addresses.map((path) => normalizeCacheKey(path).key)
  for (const key of keys) await store.set(key, { html: 'x' })
  await registry.invalidatePath('/sobre')
  expect(await Promise.all(keys.map(async (key) => (await store.get(key)) !== null))).toEqual([
    false,
    false,
    false,
    true,
  ])
})
