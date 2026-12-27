/**
 * Configuração declarativa com tipos exatos.
 *
 * Mesmas funções de `@fluxstack/config`, corrigindo dois pontos dos helpers:
 * - campo com valor padrão é `T`, não `T | undefined`;
 * - número inválido na variável de ambiente (`PORT=abc`) falha na partida com o
 *   nome da variável, em vez de virar `undefined` calado.
 */
import { config as base, type ConfigField } from '@fluxstack/config'

export { defineConfig, defineNestedConfig, defineReactiveConfig } from '@fluxstack/config'
export type { ConfigField, ConfigSchema, InferConfig } from '@fluxstack/config'

/** Campo que sempre tem valor: o da variável de ambiente ou o padrão. */
export type FieldWithDefault<T> = ConfigField<T> & { default: T }

function string(envVar: string, defaultValue: string, required?: boolean): FieldWithDefault<string>
function string(envVar: string, defaultValue?: string, required?: boolean): ConfigField<string>
function string(envVar: string, defaultValue?: string, required = false): ConfigField<string> {
  return base.string(envVar, defaultValue, required)
}

function number(envVar: string, defaultValue: number, required?: boolean): FieldWithDefault<number>
function number(envVar: string, defaultValue?: number, required?: boolean): ConfigField<number>
function number(envVar: string, defaultValue?: number, required = false): ConfigField<number> {
  return {
    ...base.number(envVar, defaultValue, required),
    transform: (value) => {
      const parsed = Number(value)
      if (Number.isNaN(parsed)) throw new Error(`${envVar} must be a number (got: ${JSON.stringify(value)})`)
      return parsed
    },
  }
}

function boolean(envVar: string, defaultValue: boolean, required?: boolean): FieldWithDefault<boolean>
function boolean(envVar: string, defaultValue?: boolean, required?: boolean): ConfigField<boolean>
function boolean(envVar: string, defaultValue?: boolean, required = false): ConfigField<boolean> {
  return base.boolean(envVar, defaultValue, required)
}

function array(envVar: string, defaultValue: string[], required?: boolean): FieldWithDefault<string[]>
function array(envVar: string, defaultValue?: string[], required?: boolean): ConfigField<string[]>
function array(envVar: string, defaultValue?: string[], required = false): ConfigField<string[]> {
  return base.array(envVar, defaultValue, required)
}

function oneOf<const T extends readonly string[]>(
  envVar: string,
  values: T,
  defaultValue: T[number],
  required?: boolean,
): FieldWithDefault<T[number]>
function oneOf<const T extends readonly string[]>(
  envVar: string,
  values: T,
  defaultValue?: T[number],
  required?: boolean,
): ConfigField<T[number]>
function oneOf<const T extends readonly string[]>(
  envVar: string,
  values: T,
  defaultValue?: T[number],
  required = false,
): ConfigField<T[number]> {
  return base.enum(envVar, values, defaultValue, required)
}

export const config = { string, number, boolean, array, enum: oneOf }
