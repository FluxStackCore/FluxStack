// O <head> das páginas.
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { appConfig } from '@config'
import {
  fixedMetadata,
  MetadataTags,
  readMetadata,
  readSiteMetadata,
  type Metadata,
  type PageHead,
} from '@core/client/framework/metadata'
import { buildRouteTable, type PageFiles, type PageModule } from '@core/client/framework/route-table'

const head = (metadata: PageHead) => renderToStaticMarkup(createElement(MetadataTags, metadata))
const read = (module: Partial<PageModule>, params = {}) =>
  readMetadata(buildRouteTable({ '../pages/a.tsx': { default: () => null, ...module } }).routes[0], params)

afterEach(() => vi.restoreAllMocks())

it('junta title/description soltos com metadata, que vence; aceita função dos params', async () => {
  expect(await read({ title: 'T', description: 'D' })).toEqual({ title: 'T', description: 'D' })
  const metadata = ({ slug }: { slug?: unknown }) => ({ title: `Post ${String(slug)}` })
  expect(await read({ title: 'T', description: 'D', metadata }, { slug: 'ola' })).toEqual({
    title: 'Post ola',
    description: 'D',
  })
  expect(await readMetadata(undefined, {})).toEqual({})
})

it('openGraph herda da página e completa os endereços com APP_URL', () => {
  vi.spyOn(appConfig, 'url', 'get').mockReturnValue('https://site.com')
  const html = head({ title: 'T', description: 'D', canonical: '/a', openGraph: { image: '/c.jpg', type: 'article' } })
  expect(html).toContain('<link rel="canonical" href="https://site.com/a"/>')
  for (const tag of [
    'property="og:title" content="T"',
    'property="og:description" content="D"',
    'property="og:url" content="https://site.com/a"',
    'property="og:image" content="https://site.com/c.jpg"',
    'property="og:type" content="article"',
    'name="twitter:card" content="summary_large_image"',
  ]) {
    expect(html).toContain(`<meta ${tag}/>`)
  }
})

it('sem openGraph não inventa nada', () => {
  expect(head({ title: 'T', robots: 'noindex' })).toBe(
    '<title>T</title><link rel="icon" type="image/svg+xml" href="/favicon.svg"/><meta name="robots" content="noindex"/>',
  )
})

describe('o que a página herda dos _layout', () => {
  const Screen = () => null
  const shop: Metadata = {
    title: { template: '%s | Loja', default: 'Loja' },
    description: 'A loja',
    openGraph: { siteName: 'Loja', image: '/capa.jpg', url: '/' },
    twitter: { site: '@loja' },
    icons: { icon: '/loja.png' },
    canonical: '/',
  }
  const page = (address: string, files: Record<string, Partial<PageModule>>) => {
    const all = Object.entries(files).map(([file, module]) => [`../pages/${file}.tsx`, { default: Screen, ...module }])
    return buildRouteTable(Object.fromEntries(all) as PageFiles).resolvePage(address)
  }
  const headOf = (address: string, files: Record<string, Partial<PageModule>>) => {
    const { route, params } = page(address, files)
    return readMetadata(route, params)
  }

  it('sem função em lugar nenhum, a leitura sem espera dá o mesmo; com uma, não vale', async () => {
    const { route, params } = page('/busca', { _layout: { metadata: shop }, busca: { title: 'Busca' } })
    expect(fixedMetadata(route!)).toEqual(await readMetadata(route, params))
    for (const files of [
      { _layout: { metadata: () => shop }, busca: {} },
      { _layout: { metadata: shop }, busca: { title: () => 'Busca' } },
    ])
      expect(fixedMetadata(page('/busca', files).route!)).toBeUndefined()
  })

  it('página sem nada: título padrão, prévia, ícone; nunca o endereço oficial', async () => {
    expect(await headOf('/busca', { _layout: { metadata: shop }, busca: {} })).toEqual({
      title: 'Loja',
      description: 'A loja',
      openGraph: { siteName: 'Loja', image: '/capa.jpg' },
      twitter: { site: '@loja' },
      icons: { icon: '/loja.png' },
    })
  })

  it('o título da página passa pelo modelo, e o openGraph dela mantém a capa', async () => {
    const own = { metadata: { title: 'R$ 10 $& off', openGraph: { type: 'article' } } }
    expect(await headOf('/busca', { _layout: { metadata: shop }, busca: own })).toMatchObject({
      title: 'R$ 10 $& off | Loja',
      openGraph: { siteName: 'Loja', image: '/capa.jpg', type: 'article' },
    })
    expect(await headOf('/busca', { _layout: { metadata: shop }, busca: { title: 'Busca' } })).toMatchObject({
      title: 'Busca | Loja',
    })
  })

  it('duas pastas: vale a mais próxima; o layout pode ser função dos params', async () => {
    const files = {
      _layout: { metadata: shop },
      'blog/_layout': {
        metadata: ({ slug }: { slug?: unknown }) => ({
          title: { template: '%s - Blog', default: `De ${String(slug)}` },
        }),
      },
      'blog/[slug]': {},
      'blog/lista': { title: 'Lista' },
      '(sem-modelo)/_layout': { title: 'Avulsa' },
      '(sem-modelo)/avulsa': {},
    }
    expect((await headOf('/blog/ola', files)).title).toBe('De ola | Loja')
    expect((await headOf('/blog/lista', files)).title).toBe('Lista - Blog')
    expect((await headOf('/avulsa', files)).title).toBe('Avulsa | Loja')
  })

  it('404 e erro ficam só com o que é do site, mesmo se a metadata do layout falhar', async () => {
    const icons = { icon: '/loja.png' }
    expect(await readSiteMetadata(page('/nada', { _layout: { metadata: shop }, index: {} }))).toEqual({ icons })
    const broken = { metadata: () => Promise.reject(new Error('banco fora')) }
    expect(await readSiteMetadata(page('/nada', { _layout: broken, index: {} }))).toEqual({})
  })
})

it('ícones, manifest e cor', () => {
  const html = head({ title: 'T', icons: { icon: '/a.png', apple: '/b.png' }, manifest: '/m', themeColor: '#111' })
  expect(html).toBe(
    '<title>T</title><link rel="icon" href="/a.png"/><link rel="apple-touch-icon" href="/b.png"/>' +
      '<link rel="manifest" href="/m"/><meta name="theme-color" content="#111"/>',
  )
})
