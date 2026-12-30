// O <head> das páginas.
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, expect, it, vi } from 'vitest'
import { appConfig } from '@config'
import { MetadataTags, readMetadata, type Metadata } from '@client/src/framework/metadata'
import { buildRouteTable, type PageModule } from '@client/src/framework/route-table'

const head = (metadata: Metadata) => renderToStaticMarkup(createElement(MetadataTags, metadata))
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
  expect(head({ title: 'T', robots: 'noindex' })).toBe('<title>T</title><meta name="robots" content="noindex"/>')
})
