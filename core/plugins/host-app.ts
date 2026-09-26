/**
 * Acesso tipado ao app host (Elysia) a partir do `PluginContext`.
 *
 * O plugin-kit declara `context.app: unknown` (é agnóstico de framework). No
 * FluxStack o host é sempre uma instância Elysia; este guard faz o narrowing
 * uma vez, em vez de cada plugin espalhar `as Record<string, Function>`.
 */
import type { Elysia } from 'elysia'

export function isElysiaApp(value: unknown): value is Elysia {
  return (
    typeof value === 'object' &&
    value !== null &&
    typeof (value as { use?: unknown }).use === 'function' &&
    typeof (value as { get?: unknown }).get === 'function'
  )
}

/** Devolve o app Elysia do contexto ou lança erro claro (bug de wiring do host). */
export function getElysiaApp(context: { app: unknown }): Elysia {
  if (!isElysiaApp(context.app)) {
    throw new TypeError('[FluxStack] PluginContext.app não é uma instância Elysia')
  }
  return context.app
}
