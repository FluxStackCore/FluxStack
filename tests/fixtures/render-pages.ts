// Abre páginas de um build feito por build-pages.ts e escreve o que elas devolveram, em JSON.
// Uso: bun tests/fixtures/render-pages.ts <pasta do build> <endereço>...
import { join } from 'path'
import { pathToFileURL } from 'url'
import { sitemapXml } from '@core/plugins/built-in/rsc/sitemap'

interface Bundle {
  default: (request: Request) => Promise<Response>
  warnings: string[]
  prerenderPaths: () => Promise<string[]>
  sitemapPaths: () => Promise<string[]>
}

const [out = '', ...paths] = process.argv.slice(2)
const bundle = (await import(pathToFileURL(join(out, 'rsc', 'index.js')).href)) as Bundle
const pages: Record<string, { status: number; html: string }> = {}
for (const path of paths) {
  const response = await bundle.default(new Request(`http://localhost${path}`))
  pages[path] = { status: response.status, html: await response.text() }
}
const { warnings } = bundle
const result = {
  pages,
  warnings,
  prerender: await bundle.prerenderPaths(),
  sitemap: await sitemapXml('https://site.com', await bundle.sitemapPaths()),
}
process.stdout.write(`@@${JSON.stringify(result)}`)
process.exit(0)
