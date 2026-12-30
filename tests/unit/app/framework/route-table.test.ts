// Rotas por arquivo: páginas, telas especiais e a mais próxima de um endereço sem página.
import { describe, expect, expectTypeOf, it } from 'vitest'
import { buildRouteTable, type RouteParams } from '@client/src/framework/route-table'

const Page = () => null
const Client = Object.assign(() => null, { $$typeof: Symbol.for('react.client.reference') })
const table = (...files: string[]) =>
  buildRouteTable(
    Object.fromEntries(files.map((f) => [`../pages/${f}.tsx`, { default: f.includes('_error') ? Client : Page }])),
  )

describe('páginas', () => {
  it('converte arquivos em rotas; `_` e PascalCase não viram rota', () => {
    const { routes } = table(
      'index',
      'sobre',
      'blog/index',
      'blog/[slug]',
      'docs/[...rest]',
      'HomePage',
      '_layout',
      'blog/_error',
      'blog/_not-found',
      '_partes/menu',
    )
    expect(routes.map((r) => r.path)).toEqual(['/', '/blog', '/blog/:slug', '/docs/*', '/sobre'])
  })

  it('export com nome quase certo gera aviso; auxiliar com outro nome, não', () => {
    const module = { default: Page, titel: 'x', metdata: {}, staticParam: [], POSTS: [], formatDate: 1, title: 'ok' }
    const { warnings } = buildRouteTable({ '../pages/blog/index.tsx': module })
    expect(warnings).toEqual([
      'pages/blog/index.tsx: exporta `titel`, que não faz nada. Seria `title`?',
      'pages/blog/index.tsx: exporta `metdata`, que não faz nada. Seria `metadata`?',
      'pages/blog/index.tsx: exporta `staticParam`, que não faz nada. Seria `staticParams`?',
    ])
  })

  it('o menu usa o título de `metadata`', () => {
    const { routes } = buildRouteTable({ '../pages/sobre.tsx': { default: Page, metadata: { title: 'Quem somos' } } })
    expect(routes[0]).toMatchObject({ navLabel: 'Quem somos' })
  })

  it('o caminho do arquivo diz os params que existem', () => {
    expectTypeOf<RouteParams<'loja/[id]/[...resto]'>>().toEqualTypeOf<{ id: string; resto: string[] }>()
    expectTypeOf<RouteParams>().toEqualTypeOf<Record<string, string | string[]>>()
  })

  it('extrai params, inclusive com hífen e catch-all', () => {
    const { matchRoute } = table('loja/[id-produto]/[aba]', 'docs/[...rest]')
    expect(matchRoute('/loja/9/fotos/')?.params).toEqual({ 'id-produto': '9', aba: 'fotos' })
    expect(matchRoute('/docs/a/b')?.params).toEqual({ rest: ['a', 'b'] })
    expect(matchRoute('/loja/9')).toBeUndefined()
  })

  it('a rota mais específica vence, mesmo contra catch-all na raiz', () => {
    const { matchRoute } = table('[...rest]', 'blog/[slug]', 'blog/novo')
    expect(matchRoute('/blog/novo')?.route.path).toBe('/blog/novo')
    expect(matchRoute('/blog/x')?.route.path).toBe('/blog/:slug')
    expect(matchRoute('/outra/x')?.route.path).toBe('/*')
  })

  it('acento no nome do arquivo e no parâmetro', () => {
    const { resolvePage, routes } = table('preços', 'tag/[nome]', 'docs/[...rest]')
    expect(routes.map((r) => [r.path, r.navLabel])).toContainEqual(['/pre%C3%A7os', 'Preços'])
    for (const path of ['/pre%C3%A7os', '/pre%c3%a7os'])
      expect(resolvePage(path)).toMatchObject({ pathname: '/pre%C3%A7os', route: { path: '/pre%C3%A7os' } })
    expect(resolvePage('/tag/promo%C3%A7%C3%A3o').params).toEqual({ nome: 'promoção' })
    expect(resolvePage('/tag/100%25').params).toEqual({ nome: '100%' })
    expect(resolvePage('/docs/a%2Fb/c').params).toEqual({ rest: ['a/b', 'c'] })
    expect(resolvePage('/tag/a%2Fb').params).toEqual({ nome: 'a/b' })
  })

  it('codificação quebrada ou disfarçada não chega a página nenhuma', () => {
    const { resolvePage } = table('admin', 'tag/[nome]', 'tag/_not-found')
    for (const path of ['/tag/x%', '/%61dmin', '/tag/%E0%A4%A']) expect(resolvePage(path).route).toBeUndefined()
  })

  it('título em função não vira nome do menu', () => {
    const { routes } = buildRouteTable({ '../pages/sobre.tsx': { default: Page, title: () => 'x' } })
    expect(routes[0].navLabel).toBe('Sobre')
  })
})

describe('telas especiais', () => {
  it('aninha da raiz até a pasta da página', () => {
    const { resolvePage } = table('_layout', 'a/_loading', 'a/b/_layout', 'a/b/c', 'z/_layout')
    expect(resolvePage('/a/b/c').segments.map((s) => [s.depth, Boolean(s.Layout), Boolean(s.Loading)])).toEqual([
      [0, true, false],
      [1, false, true],
      [2, true, false],
    ])
  })

  it('endereço sem página usa a pasta mais próxima, com os params dela', () => {
    const { resolvePage } = table('_not-found', 'u/[id]/_not-found', 'u/novo/_not-found')
    expect(resolvePage('/u/7/x/y')).toMatchObject({ params: { id: '7' } })
    expect(resolvePage('/u/7/x/y').segments).toHaveLength(2)
    expect(resolvePage('/u/novo/x').params).toEqual({})
    expect(resolvePage('/usuario').segments).toHaveLength(1)
  })

  it('_error sem "use client" falha com mensagem clara', () => {
    expect(() => buildRouteTable({ '../pages/_error.tsx': { default: Page } })).toThrow(/use client/)
  })
})
