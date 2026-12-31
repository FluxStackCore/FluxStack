/** Configuração declarativa. Import único do framework e do app para `@fluxstack/config`. */
export { config, defineConfig, defineNestedConfig, defineReactiveConfig } from '@fluxstack/config'
export type { ConfigField, ConfigSchema, InferConfig } from '@fluxstack/config'

/** Número inteiro dentro de uma faixa. Fora dela o servidor não inicia, e a mensagem diz o que é aceito. */
export function integerBetween(env: string, defaultValue: number, min: number, max = Number.MAX_SAFE_INTEGER) {
  const range = max === Number.MAX_SAFE_INTEGER ? `${min} ou mais` : `de ${min} a ${max}`
  return {
    type: 'number' as const,
    env,
    default: defaultValue,
    validate: (value: number) =>
      (Number.isInteger(value) && value >= min && value <= max) || `${env} precisa ser um número inteiro, ${range}`,
  }
}
