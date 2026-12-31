/** `/sitemap.xml` e `/robots.txt`, montados na hora com as páginas do app. */
import { everyLanguage } from '../../../utils/page-language'
import { processSingleton } from './scope'

type PathList = () => string[] | Promise<string[]>
const extra = processSingleton('sitemap', () => new Set<PathList>())

/**
 * Acrescenta endereços que as páginas não informam, a cada pedido de `/sitemap.xml`:
 *
 *   addSitemapPaths(async () => (await listProducts()).map(({ id }) => `/produto/${id}`))
 *
 * Num site com idiomas, cada um entra em todos. Página dinâmica com `staticParams` já entra sozinha.
 */
export function addSitemapPaths(list: PathList): void {
  extra.add(list)
}

const escapeXml = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;')

export async function sitemapXml(base: string, pages: string[]): Promise<string> {
  const more = await Promise.all([...extra].map((list) => list()))
  const urls = [...new Set([...pages, ...more.flat().flatMap(everyLanguage)])].map((path) => new URL(path, base).href)
  const entries = urls.map((url) => `  <url><loc>${escapeXml(url)}</loc></url>\n`).join('')
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${entries}</urlset>\n`
}

export const robotsTxt = (base: string) =>
  `User-agent: *\nDisallow: /api/\n\nSitemap: ${new URL('/sitemap.xml', base).href}\n`
