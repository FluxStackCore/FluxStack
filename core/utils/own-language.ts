/** Os idiomas em que o framework fala com quem visita o site. */
export type OwnLanguage = 'pt' | 'en'

/** O mais próximo do idioma da página: português para `pt-*` ou sem idioma, inglês para os outros. */
export const ownLanguage = (lang: string | undefined): OwnLanguage => (!lang || /^pt\b/i.test(lang) ? 'pt' : 'en')
