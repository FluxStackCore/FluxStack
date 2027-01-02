// Um site com dois idiomas e dois grupos de páginas, com o build de verdade.
import { execFileSync } from 'child_process'
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'fs'
import { tmpdir } from 'os'
import { join, resolve } from 'path'
import { afterAll, beforeAll, expect, it } from 'vitest'

const ROOT = resolve(__dirname, '../../../..')
const out = mkdtempSync(join(tmpdir(), 'flux-idiomas-'))
const ADDRESSES = [
  '/',
  '/en',
  '/sobre',
  '/en/sobre',
  '/produto/caneca',
  '/en/produto/caneca',
  '/en/produto/camisa',
  '/lei',
  '/nada',
  '/en/nada',
]

let site: {
  pages: Record<string, { status: number; html: string }>
  warnings: string[]
  prerender: string[]
  sitemap: string
}

const bun = (...args: string[]) =>
  execFileSync('bun', args, {
    cwd: ROOT,
    encoding: 'utf8',
    stdio: 'pipe',
    env: {
      ...process.env,
      NODE_ENV: 'production',
      RSC_ENABLED: 'true',
      APP_URL: 'https://site.com',
      FLUXSTACK_PAGES_DIR: 'tests/fixtures/idiomas/pages',
    },
  })

/** O HTML sem os scripts, que repetem o conteúdo no formato do React. */
const page = (path: string) =>
  (site.pages[path]?.html ?? '').replace(/<script>.*?<\/script>/gs, '').replace(/<!-- -->/g, '')

beforeAll(() => {
  bun('tests/fixtures/build-pages.ts', out)
  site = JSON.parse(bun('tests/fixtures/render-pages.ts', out, ...ADDRESSES).split('@@')[1] ?? '')
}, 120_000)
afterAll(() => rmSync(out, { recursive: true, force: true }))

it('cada endereço no seu idioma: textos, números, datas, título e menu', () => {
  for (const [path, lang, ...texts] of [
    ['/sobre', 'pt-BR', 'Quem somos</h1>', '1.234 visitas', '1 de março de 2026', '<title>Quem somos', '>Início</a>'],
    ['/en/sobre', 'en', 'Who we are</h1>', '1,234 visits', 'March 1, 2026', '<title>Who we are', '>Home</a>'],
  ]) {
    expect(page(path!)).toContain(`<html lang="${lang}"`)
    for (const text of texts) expect(page(path!)).toContain(text)
  }
})

it('os links ficam no idioma, e cada página aponta para ela mesma no outro', () => {
  expect(page('/en')).toContain('href="/en/produto/caneca"')
  expect(page('/')).toContain('href="/produto/caneca"')
  for (const path of ['/sobre', '/en/sobre']) {
    expect(page(path)).toMatch(/<a href="\/sobre"[^>]*>português \(Brasil\)</i)
    expect(page(path)).toMatch(/<a href="\/en\/sobre"[^>]*>English</)
    expect(page(path)).toContain(`<link rel="canonical" href="https://site.com${path}"/>`)
    expect(page(path)).toContain(`property="og:url" content="https://site.com${path}"`)
    expect(page(path)).toContain('<link rel="alternate" hrefLang="pt-BR" href="https://site.com/sobre"/>')
    expect(page(path)).toContain('<link rel="alternate" hrefLang="en" href="https://site.com/en/sobre"/>')
    expect(page(path)).toContain('<link rel="alternate" hrefLang="x-default" href="https://site.com/sobre"/>')
  }
})

it('usePathname() traz o idioma, como a barra de endereços', () => {
  for (const path of ['/', '/en', '/sobre', '/en/sobre']) expect(page(path)).toContain(`aqui: ${path}<`)
})

it('página que só existe em alguns idiomas não aponta para os outros', () => {
  expect(page('/lei')).toContain('<link rel="canonical" href="https://site.com/lei"/>')
  expect(page('/lei')).toContain('hrefLang="pt-BR" href="https://site.com/lei"')
  expect(page('/lei')).toContain('hrefLang="x-default" href="https://site.com/lei"')
  expect(page('/lei')).not.toContain('<link rel="alternate" hrefLang="en"')
})

it('a tela de "não encontrado" que vem com o framework sai no idioma da página', () => {
  expect(page('/nada')).toContain('Esta página não existe.')
  expect(page('/nada')).toContain('<a href="/">Voltar ao início</a>')
  expect(page('/en/nada')).toContain('This page does not exist.')
  expect(page('/en/nada')).toContain('<a href="/en">Back to the home page</a>')
})

it('o título de "não encontrado" sai no idioma da página', () => {
  expect(page('/en/produto/camisa')).toContain('<title>Page not found')
})

it('cada grupo tem a própria moldura e a própria tela de "não encontrado"', () => {
  expect(page('/en/sobre')).toContain('data-grupo="site"')
  expect(page('/en/produto/caneca')).toContain('data-grupo="loja"')
  expect(page('/en/produto/caneca')).not.toContain('data-grupo="site"')
  expect(site.pages['/en/produto/camisa']?.status).toBe(404)
  expect(page('/en/produto/camisa')).toContain('sem produto (en)')
})

it('o build e o sitemap têm os endereços de cada idioma, com o staticParams de cada um', () => {
  const expected = [
    '/',
    '/en',
    '/en/produto/caneca',
    '/en/sobre',
    '/lei',
    '/produto/camisa',
    '/produto/caneca',
    '/sobre',
  ]
  expect([...site.prerender].sort()).toEqual(expected)
  const urls = [...site.sitemap.matchAll(/<loc>https:\/\/site\.com(.*?)<\/loc>/g)].map(([, path]) => path)
  expect(urls.sort()).toEqual(expected)
})

it('avisa o que falta traduzir', () => {
  expect(site.warnings).toEqual([expect.stringContaining('sem tradução em en, saem em pt-BR: segredo.interno')])
})

it('o navegador só recebe os textos da tela que os usa', () => {
  const files = readdirSync(join(out, 'client', 'assets'))
  const code = files.map((file) => readFileSync(join(out, 'client', 'assets', file), 'latin1')).join('\n')
  for (const text of ['Who we are', 'Your name', 'TEXTO-QUE-NENHUMA-TELA-USA']) expect(code).not.toContain(text)
  const html = site.pages['/en/produto/caneca']?.html ?? ''
  expect(html).toContain('Your name')
  for (const text of ['Seu nome', 'Welcome', 'TEXTO-QUE-NENHUMA-TELA-USA']) expect(html).not.toContain(text)
})
