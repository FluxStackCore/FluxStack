/**
 * Site em vários idiomas: `/sobre` no idioma padrão, `/en/sobre` nos outros.
 *
 * Só no servidor. A lista vem de `createI18n` (app/client/src/framework/i18n.tsx); vazia, nada aqui muda nada.
 */
import { AsyncLocalStorage } from 'node:async_hooks'
import type { Href } from './href'
import { isPageRoute, mayBePage } from './page-route'
import { processSingleton } from './process-singleton'
import { LANGUAGE_COOKIE } from './rsc-action'

/** Uma página: o endereço sem o idioma, e o idioma (`undefined` num site de um só). */
export interface PageAddress {
  pathname: string
  lang?: string | undefined
}

/** O primeiro é o padrão. O servidor e as páginas têm cópias próprias deste módulo, e a mesma lista. */
const site = processSingleton('languages', () => ({
  langs: [] as string[],
  /** Só a tabela de rotas sabe que `/tags/next.js` é página, e não arquivo. */
  hasPage: (_path: string): boolean => false,
}))
const current = processSingleton('page-address', () => new AsyncLocalStorage<PageAddress | undefined>())

export function setLanguages(langs: string[]): void {
  site.langs = langs
}

export function setPages(hasPage: (path: string) => boolean): void {
  site.hasPage = hasPage
}

/** `/en/sobre` → `{ lang: 'en', path: '/sobre' }`. Sem prefixo, é o idioma padrão. */
export function splitLanguage(address: string): { lang: string | undefined; path: string } {
  const first = /^\/([^/?#]*)/.exec(address)?.[1] ?? ''
  if (!site.langs.slice(1).includes(first)) return { lang: site.langs[0], path: address }
  return { lang: first, path: address.slice(first.length + 1).replace(/^(?!\/)/, '/') }
}

/** O endereço de uma página daqui em outro idioma; o que não é página fica como está. */
export function localPath(address: string, lang: string | undefined): Href {
  const bare = address.replace(/[?#].*/, '')
  const isPage =
    /^\/(?!\/)/.test(address) && (isPageRoute(bare) || (mayBePage(bare) && site.hasPage(splitLanguage(bare).path)))
  if (!isPage || lang === undefined) return address as Href
  const { path } = splitLanguage(address)
  return (lang === site.langs[0] ? path : `/${lang}${path.replace(/^\/(?=$|[?#])/, '')}`) as Href
}

/** A mesma página em todos os idiomas. */
export const everyLanguage = (address: string): string[] =>
  site.langs.length > 0 ? site.langs.map((lang) => localPath(address, lang)) : [address]

/** Roda sabendo qual página está sendo montada: é daqui que `getT()` tira o idioma. */
export function onPage<T>(page: PageAddress, run: () => T): T {
  return page.lang === undefined ? run() : current.run(page, run)
}

/** O que o cache guarda para todos os idiomas não pode depender do da página que pediu. */
export function outsidePage<T>(run: () => T): T {
  return current.getStore() ? current.run(undefined, run) : run()
}

export function currentPage(): PageAddress {
  const page = current.getStore()
  if (!page) {
    throw new Error(
      'Não há página de onde tirar o idioma. Em cached(), numa rota da API ou numa tarefa, passe o idioma: ' +
        "getT('grupo', 'en'). No topo do módulo, use uma função: `export const title = () => getT('grupo')('titulo')`.",
    )
  }
  return page
}

/** Do header `Accept-Language`, o idioma do site que a pessoa prefere: o mesmo, ou de outro país (pt-PT → pt-BR). */
function fromBrowser(header: string): string | undefined {
  const base = (lang: string) => lang.toLowerCase().split('-')[0]
  const wanted = header
    .split(',')
    .map((item) => {
      const [tag = '', q = '1'] = item.trim().split(/\s*;\s*q=/)
      return { tag, q: Number(q) }
    })
    .filter(({ tag, q }) => tag && q > 0)
    .sort((a, b) => b.q - a.q)
  for (const { tag } of wanted) {
    const same = site.langs.find((lang) => lang.toLowerCase() === tag.toLowerCase())
    const found = same ?? site.langs.find((lang) => base(lang) === base(tag))
    if (found) return found
  }
  return undefined
}

/**
 * Para onde levar quem abre o site em `/`: `/en`, ou null para ficar. Vale o idioma que a pessoa escolheu no site
 * e, até ela escolher, o do navegador. Nos outros endereços nada muda: o idioma é o do link.
 */
export function preferredHome(headers: Headers): string | null {
  // Clicou em "Português" sem JavaScript, ou em qualquer link daqui para `/`.
  if (site.langs.length < 2 || headers.get('sec-fetch-site') === 'same-origin') return null
  const chosen = new RegExp(`(?:^|;\\s*)${LANGUAGE_COOKIE}=([^;]*)`).exec(headers.get('cookie') ?? '')?.[1]
  const lang = site.langs.find((known) => known === chosen) ?? fromBrowser(headers.get('accept-language') ?? '')
  return lang === undefined || lang === site.langs[0] ? null : localPath('/', lang)
}
