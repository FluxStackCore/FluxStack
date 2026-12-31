// Site em vários idiomas. Só entra no projeto se existir app/client/src/messages/index.ts:
//
//   import { createI18n } from '../framework/i18n'
//   import en from './en'
//   import ptBR from './pt-BR'
//
//   export const i18n = createI18n({ 'pt-BR': ptBR }, { en }) // o padrão, sem prefixo; os outros: /en/sobre
//   export const { getT, getLang, href } = i18n
//
// Guia: https://github.com/FluxStackCore/FluxStack/blob/main/LLMD/resources/i18n.md
import type { Href } from '@core/utils/href'
import { currentPage, localPath, setLanguages } from '@core/utils/page-language'
import { LanguageLink } from './LanguageLink'
import { createT, type Message, type Texts } from './translate'

/** Textos de um idioma: `{ grupo: { chave: 'texto' } }`. */
export type Catalog = Record<string, Record<string, Message>>

/** Outro idioma: as mesmas chaves. As que faltam saem no idioma padrão, com aviso. */
export type Translation<Base extends Catalog> = {
  [Group in keyof Base]?: { [Key in keyof Base[Group]]?: Message }
}

/** `português (Brasil)`, `English`: cada um no próprio idioma. */
const nameOf = (lang: string) => new Intl.DisplayNames(lang, { type: 'language' }).of(lang) ?? lang

function missingIn(base: Catalog, translation: Translation<Catalog>): string[] {
  return Object.entries(base).flatMap(([group, messages]) =>
    Object.keys(messages)
      .filter((key) => translation[group]?.[key] === undefined)
      .map((key) => `${group}.${key}`),
  )
}

export function createI18n<Default extends string, Base extends Catalog, Other extends string = never>(
  main: Record<Default, Base>,
  others: Record<Other, Translation<Base>>,
) {
  type Lang = Default | Other
  const [[mainLang, base]] = Object.entries(main) as [[Default, Base]]
  const translations = others as Partial<Record<Lang, Translation<Base>>>
  const langs = [mainLang, ...(Object.keys(others) as Other[])]
  setLanguages(langs)

  /** Idioma da página que está sendo montada, ou de onde a Server Action foi chamada. */
  const getLang = () => currentPage().lang as Lang

  /** Os textos de um grupo. `t.texts` são os mesmos para passar a uma tela client, que usa `createT(texts)`. */
  function getT<Group extends keyof Base>(group: Group, lang: Lang = getLang()) {
    type Key = keyof Base[Group] & string
    const texts: Texts<Key> = { lang, messages: { ...base[group], ...translations[lang]?.[group] } }
    return Object.assign(createT(texts), { texts })
  }

  /** O endereço de uma página no idioma atual: `/sobre` → `/en/sobre`. */
  const href = (path: Href, lang: Lang = getLang()) => localPath(path, lang)

  /** Links para esta mesma página nos outros idiomas. A escolha fica guardada para a próxima visita. */
  function LanguageSwitch({ className }: { className?: string }) {
    const { lang, pathname } = currentPage()
    return langs.map((other) => (
      <LanguageLink
        key={other}
        lang={other}
        href={localPath(pathname, other)}
        current={other === lang}
        className={className}
      >
        {nameOf(other)}
      </LanguageLink>
    ))
  }

  const warnings = (Object.keys(others) as Other[]).flatMap((lang) => {
    const missing = missingIn(base, others[lang])
    if (missing.length === 0) return []
    return [`messages: sem tradução em ${lang}, saem em ${mainLang}: ${missing.join(', ')}`]
  })

  return { langs, getLang, getT, href, LanguageSwitch, warnings }
}

/** O que o framework usa de messages/index.ts. */
export type I18n = Pick<ReturnType<typeof createI18n>, 'langs' | 'LanguageSwitch' | 'warnings'>
