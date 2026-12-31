/**
 * Rotas do React Router (`App.tsx`, modo SPA) que não têm página em `pages/`. Quem liga as páginas no servidor continua
 * com o `App.tsx` no projeto, mas ele deixa de valer: sem este aviso, as telas viram 404 e o build passa.
 */
import { existsSync, readdirSync, readFileSync } from 'fs'
import { join } from 'path'
import { fileParts, isPageFile, pageParts } from '../utils/page-files'

const CLIENT = join('app', 'client', 'src')

/** A abertura de uma tag, até o `>` dela: o de um atributo como `element={<Tela />}` não conta. */
function openingTag(source: string, start: number): string {
  let depth = 0
  for (let i = start; i < source.length; i++) {
    if (source[i] === '{') depth++
    else if (source[i] === '}') depth--
    else if (source[i] === '>' && depth === 0) return source.slice(start, i + 1)
  }
  return source.slice(start)
}

/** Sem o que está entre chaves, menos o texto de `path={'/x'}`. */
function ownAttributes(tag: string): string {
  let text = tag.replace(/\bpath=\{\s*(["'`])([^"'`$]*)\1\s*\}/g, 'path="$2"')
  for (let before = ''; before !== text; ) {
    before = text
    text = text.replace(/\{[^{}]*\}/g, '')
  }
  return text
}

/** Os endereços dos `<Route>`, com os aninhados já juntos ao de cima. Rota montada por código não aparece. */
export function routePaths(source: string): string[] {
  const code = source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|\s)\/\/.*$/gm, '$1')
  const found: string[] = []
  const parents: string[] = []
  for (const { 0: tag, index } of code.matchAll(/<\/?Route\b/g)) {
    if (tag.startsWith('</')) {
      parents.pop()
      continue
    }
    const opening = openingTag(code, index)
    const attributes = ownAttributes(opening)
    const path = /\bpath=["']([^"']*)["']/.exec(attributes)?.[1]
    const above = parents.at(-1) ?? ''
    const address = path === undefined ? above : path.startsWith('/') ? path : `${above}/${path}`
    const draws = /\b(?:element|Component|lazy)=/.test(attributes)
    if (draws && (path !== undefined || /\bindex\b/.test(attributes))) found.push(address)
    if (!opening.endsWith('/>')) parents.push(address)
  }
  const clean = found.map((path) => `/${path.split('/').filter(Boolean).join('/')}`)
  return [...new Set(clean)].filter((path) => !path.includes('*'))
}

const isParam = (part: string) => /^\[.+\]$/.test(part)

/** `/clientes/:id` → `['clientes', '[id]']`, como numa pasta de páginas. */
const asPage = (path: string) =>
  path
    .split('/')
    .filter(Boolean)
    .map((part) => part.replace(/^:([^?]+)\??$/, '[$1]'))

function opens(page: string[], route: string[]): boolean {
  if (page.at(-1)?.startsWith('[...')) {
    return route.length >= page.length && opens(page.slice(0, -1), route.slice(0, page.length - 1))
  }
  return page.length === route.length && page.every((part, i) => isParam(part) || part === route[i])
}

export interface MissingPage {
  path: string
  /** O arquivo a criar. */
  file: string
}

/** @param files arquivos de `pages/`, como `blog/[slug].tsx` */
export function routesWithoutPage(source: string, files: string[]): MissingPage[] {
  const pages = files
    .map((file) => fileParts(`/pages/${file.replace(/\\/g, '/')}`))
    .filter(isPageFile)
    .map(pageParts)
  return routePaths(source)
    .map((path) => ({ path, parts: asPage(path) }))
    .filter(({ parts }) => !pages.some((page) => opens(page, parts)))
    .map(({ path, parts }) => {
      // `Sobre.tsx`, com maiúscula, seria um componente auxiliar, e não uma página.
      const name = parts.length === 0 || /^[A-Z]/.test(parts.at(-1) ?? '') ? [...parts, 'index'] : parts
      return { path, file: `app/client/src/pages/${name.join('/')}.tsx` }
    })
}

/** O aviso para o build e o dev, ou null. Só chame com as páginas no servidor ligadas. */
export function missingPagesNotice(root = process.cwd()): string | null {
  const [app, pages] = [join(root, CLIENT, 'App.tsx'), join(root, CLIENT, 'pages')]
  if (!existsSync(app) || !existsSync(pages)) return null
  const files = readdirSync(pages, { recursive: true, encoding: 'utf8' }).filter((file) => file.endsWith('.tsx'))
  const missing = routesWithoutPage(readFileSync(app, 'utf-8'), files)
  if (missing.length === 0) return null
  const width = Math.max(...missing.map(({ path }) => path.length))
  return [
    `App.tsx tem ${missing.length} ${missing.length === 1 ? 'rota' : 'rotas'} sem página. Com páginas no servidor, respondem 404:`,
    ...missing.map(({ path, file }) => `  ${path.padEnd(width)}   crie ${file}`),
    'As rotas de App.tsx não valem neste modo, e a página inicial é pages/index.tsx. Molde:',
    "  'use client'",
    "  export { ClientesPage as default } from '../screens/Clientes'",
    'Na tela, troque o `Link` e o `useNavigate` do react-router pelo `RscLink` de framework/RscLink: aqui não há <Router>.',
    'Se não usa mais essas telas, apague as rotas de App.tsx.',
  ].join('\n')
}
