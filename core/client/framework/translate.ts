// O texto pronto a partir da mensagem: valores, plural e números no idioma. Serve ao servidor e ao navegador.

/** Texto fixo, com valores (`Olá, {nome}`), ou uma forma para cada plural, escolhida por `count`. */
export type Message = string | ({ other: string } & Partial<Record<Intl.LDMLPluralRule, string>>)

/** Os textos de um grupo, como dado simples: o servidor passa a uma tela client por prop. */
export interface Texts<Key extends string = string> {
  lang: string
  messages: Record<Key, Message>
}

/** Número sai no formato do idioma (1.234); para um ano ou código, passe texto. */
export type Values = Record<string, string | number>

export function createT<Key extends string>({ lang, messages }: Texts<Key>) {
  return (key: Key, values: Values = {}): string => {
    const message = messages[key]
    const text =
      typeof message === 'string'
        ? message
        : (message[new Intl.PluralRules(lang).select(Number(values.count))] ?? message.other)
    return text.replace(/\{([^{}]+)\}/g, (placeholder, name: string) => {
      const value = values[name] ?? placeholder
      return typeof value === 'number' ? new Intl.NumberFormat(lang).format(value) : value
    })
  }
}
