import { expect, it } from 'vitest'
import { addSitemapPaths, robotsTxt, sitemapXml } from '@core/plugins/built-in/rsc/sitemap'

it('junta as páginas com os endereços acrescentados, sem repetir e com o XML escapado', async () => {
  addSitemapPaths(async () => ['/produto/1', '/sobre', '/busca?a=1&b=2'])
  const xml = await sitemapXml('https://site.com', ['/', '/sobre'])
  expect(xml.match(/<loc>.*?<\/loc>/g)).toEqual([
    '<loc>https://site.com/</loc>',
    '<loc>https://site.com/sobre</loc>',
    '<loc>https://site.com/produto/1</loc>',
    '<loc>https://site.com/busca?a=1&amp;b=2</loc>',
  ])
})

it('robots.txt aponta o sitemap', () => {
  expect(robotsTxt('https://site.com')).toContain('Sitemap: https://site.com/sitemap.xml\n')
})
