// Rotas por arquivo: páginas, telas especiais e a mais próxima de um endereço sem página.
import { describe, expect, expectTypeOf, it } from 'vitest'
import {
  buildRouteTable,
  withDefaultScreens,
  type PageDocument,
  type PageFiles,
  type PageProps,
  type RouteParams,
} from '@core/client/framework/route-table'
import type { Metadata } from '@core/client/framework/metadata'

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

  it('página vazia só quebra a si mesma, com um erro que diz o arquivo e o que falta', () => {
    const { routes } = buildRouteTable({
      '../pages/index.tsx': { default: Page },
      '../pages/nova.tsx': { default: undefined },
    })
    expect(routes.find(({ path }) => path === '/nova')?.Component).toThrow('pages/nova.tsx não exporta a tela')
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

  it('`nav` de uma página client não chega como texto: vale o nome do arquivo, com aviso', () => {
    // No servidor, todo export de um arquivo 'use client' vira uma função que lança se chamada.
    const reference = Object.assign(() => {}, { $$typeof: Symbol.for('react.client.reference') })
    const { routes, warnings } = buildRouteTable({
      '../pages/painel.tsx': { default: reference as never, nav: reference as never },
    })
    expect(routes[0]).toMatchObject({ navLabel: 'Painel' })
    expect(warnings.join()).toContain('pages/painel.tsx')
  })

  it('título, cache e o resto num arquivo client: a página abre sem eles, com aviso', () => {
    const reference = Object.assign(
      () => {
        throw new Error('client reference')
      },
      { $$typeof: Symbol.for('react.client.reference') },
    ) as never
    const exported = { title: reference, metadata: reference, cache: reference, staticParams: reference }
    const { routes, warnings } = buildRouteTable({ '../pages/painel.tsx': { default: reference, ...exported } })
    for (const name of Object.keys(exported)) expect(routes[0]).toHaveProperty(name, undefined)
    expect(routes[0]!.Component).toBe(reference)
    expect(warnings).toEqual([
      expect.stringContaining('pages/painel.tsx: `title`, `metadata`, `cache`, `staticParams`'),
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

  it('a barra no fim não muda a página: as duas formas dividem a mesma cópia no cache', () => {
    const { resolvePage } = table('index', 'blog/[slug]')
    expect(resolvePage('/blog/ola/')).toEqual(resolvePage('/blog/ola'))
    expect(resolvePage('/blog/nao/existe/').pathname).toBe('/blog/nao/existe')
    expect(resolvePage('/').pathname).toBe('/')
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

describe('grupos: pasta (nome)', () => {
  it('organiza sem aparecer no endereço, nos params nem no menu', () => {
    const { routes, matchRoute } = table('(site)/index', '(site)/sobre', '(loja)/produto/[id]', 'blog/(antigo)/arquivo')
    expect(routes.map((r) => [r.path, r.navLabel])).toEqual([
      ['/', 'Início'],
      ['/blog/arquivo', 'Arquivo'],
      ['/produto/:id', '[id]'],
      ['/sobre', 'Sobre'],
    ])
    expect(matchRoute('/produto/7')?.params).toEqual({ id: '7' })
    expect(matchRoute('/(site)/sobre')).toBeUndefined()
    expectTypeOf<PageProps<'(loja)/produto/[id]'>['params']>().toEqualTypeOf<{ id: string }>()
  })

  it('cada grupo tem a própria moldura, dentro da que vale para todos', () => {
    const { resolvePage } = table('_layout', '(site)/_layout', '(site)/sobre', '(loja)/_layout', '(loja)/carrinho')
    const folders = (path: string) => resolvePage(path).segments.map((s) => [s.folder, s.depth])
    expect(folders('/sobre')).toEqual([
      ['', 0],
      ['(site)', 0],
    ])
    expect(folders('/carrinho')).toEqual([
      ['', 0],
      ['(loja)', 0],
    ])
  })

  it('endereço sem página: a tela de uma pasta de verdade vale; a de um grupo, não', () => {
    const { resolvePage } = table('_not-found', '(loja)/_not-found', '(loja)/produto/_not-found', '(loja)/index')
    expect(resolvePage('/nada').segments.map((s) => s.folder)).toEqual([''])
    expect(resolvePage('/produto/x').segments.map((s) => s.folder)).toEqual(['', '(loja)', '(loja)/produto'])
  })

  it('a tela padrão não passa na frente da que o site definiu na raiz', () => {
    const files: PageFiles = {
      '../pages/_not-found.tsx': { default: Client },
      '../pages/(loja)/_layout.tsx': { default: Page },
      '../pages/(loja)/carrinho.tsx': { default: Page },
    }
    const chain = withDefaultScreens(buildRouteTable(files).resolvePage('/carrinho').segments, { NotFound: Page })
    expect(chain.map((s) => s.NotFound)).toEqual([Page, Client, undefined])
  })
})

describe('duas páginas no mesmo endereço', () => {
  it.each([
    [['(site)/sobre', '(loja)/sobre'], '/sobre'],
    [['(site)/index', 'index'], '/'],
    [['blog', 'blog/index'], '/blog'],
    [['(a)/blog/[slug]', '(b)/blog/[id]'], '/blog/[id]'],
  ])('%j é erro, com os dois arquivos', (files, address) => {
    const error = `pages/${files[0]}.tsx e pages/${files[1]}.tsx têm o mesmo endereço: ${address}`
    expect(() => table(...files)).toThrow(error)
  })

  it('params e catch-all na mesma pasta não são o mesmo endereço', () => {
    expect(table('blog/[slug]', 'blog/[...resto]', 'blog/novo').routes).toHaveLength(3)
  })
})

it('[[...x]], do Next, é recusado com o que usar no lugar', () => {
  const Page = () => null
  expect(() => buildRouteTable({ '../pages/docs/[[...slug]].tsx': { default: Page } })).toThrow(
    /pages\/docs\/\[\[\.\.\.slug\]\]\.tsx.*index\.tsx.*\[\.\.\.slug\]\.tsx/s,
  )
  expect(() => buildRouteTable({ '../pages/docs/[...slug].tsx': { default: Page } })).not.toThrow()
})

it('`document` vale no _layout da raiz; em outro lugar, avisa', () => {
  const root = { default: Page, document: { body: { className: 'escuro' } } }
  expect(buildRouteTable({ '../pages/_layout.tsx': root })).toMatchObject({ document: root.document, warnings: [] })
  for (const [file, module] of [
    ['../pages/blog/_layout.tsx', root],
    ['../pages/(site)/_layout.tsx', root],
    ['../pages/_error.tsx', { ...root, default: Client }],
    ['../pages/_layout.tsx', { default: Client, document: Client as unknown as PageDocument }],
  ] as [string, PageFiles[string]][]) {
    const { document, warnings } = buildRouteTable({ [file]: module })
    expect([document, warnings]).toEqual([{}, [expect.stringMatching(/`document`.*vale/)]])
  }
})

it('_layout: avisa do que não vale nele, e do que não se lê num arquivo de tela', () => {
  const warningsOf = (file: string, module: PageFiles[string]) =>
    buildRouteTable({ [`../pages/${file}`]: module }).warnings
  expect(warningsOf('_layout.tsx', { default: Page, metadata: { title: 'Loja' } })).toEqual([])
  expect(warningsOf('_layout.tsx', { default: Page, metadata: { canonical: '/' } })).toEqual([
    expect.stringMatching(/^pages\/_layout\.tsx: `canonical`/),
  ])
  expect(warningsOf('_layout.tsx', { default: Page, ...{ metdata: {} } })).toEqual([
    expect.stringContaining('Seria `metadata`?'),
  ])
  expect(warningsOf('_layout.tsx', { default: Client, metadata: Client as unknown as Metadata })).toEqual([
    expect.stringContaining("`metadata` não vale num arquivo 'use client'"),
  ])
  expect(warningsOf('blog/_not-found.tsx', { default: Page, title: 'Sumiu' })).toEqual([
    expect.stringContaining('exporta `title`, que só vale'),
  ])
})
