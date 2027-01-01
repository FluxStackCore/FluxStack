// Textos por idioma: chaves, plural, números e o que falta traduzir.
import { afterAll, describe, expect, expectTypeOf, it } from 'vitest'
import { createI18n } from '@core/client/framework/i18n'
import { createT } from '@core/client/framework/translate'
import { onPage, setLanguages } from '@core/utils/page-language'

const ptBR = {
  loja: {
    ola: 'Olá, {nome}',
    itens: { one: '{count} item', other: '{count} itens' },
    total: 'Total: {valor}',
  },
  menu: { sobre: 'Sobre' },
}
const en = { loja: { ola: 'Hi, {nome}', itens: { one: '{count} item', other: '{count} items' } } }
const i18n = createI18n({ 'pt-BR': ptBR }, { en })
afterAll(() => setLanguages([]))

const inEnglish = <T>(run: () => T) => onPage({ lang: 'en', pathname: '/sobre' }, run)

describe('getT', () => {
  it('usa o idioma da página, com valores, plural e números do idioma', () => {
    const texts = (lang: 'pt-BR' | 'en') => {
      const t = i18n.getT('loja', lang)
      return [t('ola', { nome: 'Ana' }), t('itens', { count: 1 }), t('itens', { count: 1234 })]
    }
    expect(texts('pt-BR')).toEqual(['Olá, Ana', '1 item', '1.234 itens'])
    expect(texts('en')).toEqual(['Hi, Ana', '1 item', '1,234 items'])
    expect(inEnglish(() => i18n.getT('loja')('ola', { nome: 'Bo' }))).toBe('Hi, Bo')
    expect(inEnglish(() => [i18n.getLang(), i18n.href('/contato')])).toEqual(['en', '/en/contato'])
  })

  it('texto sem tradução sai no idioma padrão, com aviso', () => {
    expect(i18n.getT('loja', 'en')('total', { valor: 'x' })).toBe('Total: x')
    expect(i18n.getT('menu', 'en')('sobre')).toBe('Sobre')
    expect(i18n.warnings).toEqual(['messages: sem tradução em en, saem em pt-BR: loja.total, menu.sobre'])
  })

  it('fora de uma página, pede o idioma', () => {
    expect(() => i18n.getT('menu')).toThrow(/passe o idioma/)
  })

  it('a tela client recebe só o grupo pedido, como dado simples', () => {
    const { texts } = i18n.getT('menu', 'en')
    const received: typeof texts = JSON.parse(JSON.stringify(texts))
    expect(received).toEqual({ lang: 'en', messages: { sobre: 'Sobre' } })
    expect(createT(received)('sobre')).toBe('Sobre')
  })

  it('chaves, grupos e idiomas são conferidos pelos tipos', () => {
    expectTypeOf(i18n.getLang).returns.toEqualTypeOf<'pt-BR' | 'en'>()
    expectTypeOf(i18n.getT<'loja'>)
      .returns.parameter(0)
      .toEqualTypeOf<'ola' | 'itens' | 'total'>()
    expectTypeOf(i18n.getT).parameter(0).toEqualTypeOf<'loja' | 'menu'>()
  })
})
