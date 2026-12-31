import { createI18n } from '@client/src/framework/i18n'

const texts = { geral: { ola: 'olá' } }
export const i18n = createI18n({ 'pt-BR': texts }, { en: { geral: { ola: 'hello' } } })
