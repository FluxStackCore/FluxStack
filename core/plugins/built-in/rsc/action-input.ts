/**
 * Validação da entrada de uma Server Action, com os schemas do Elysia.
 *
 *   const Comment = t.Object({ text: t.String({ minLength: 1, error: 'Escreva algo' }) })
 *
 *   const input = parseInput(Comment, formData)
 *   if (!input.ok) return { errors: input.errors }   // { text: 'Escreva algo' }
 *   input.data.text                                  // string
 *
 * Os tipos do TypeScript não existem em tempo de execução: qualquer pessoa pode chamar
 * a ação com qualquer valor. Só o que está no schema chega em `data`.
 */
import type { Static, TObject, TSchema } from '@sinclair/typebox'
import { Value } from '@sinclair/typebox/value'
import 'elysia' // registra os formatos ('email', 'uuid', ...)

export type ParsedInput<T> =
  | { ok: true; data: T }
  /** Mensagem por campo; `''` é a entrada como um todo. */
  | { ok: false; errors: Record<string, string> }

/** O que o navegador manda por um campo de arquivo em que ninguém escolheu nada: sem nome (no Bun, `undefined`) e vazio. */
const isBlankFile = (value: unknown) => value instanceof File && !value.name && value.size === 0

function fromForm(schema: TObject, form: FormData): Record<string, unknown> {
  const input: Record<string, unknown> = {}
  for (const [name, field] of Object.entries<TSchema>(schema.properties)) {
    const values = form.getAll(name).filter((value) => !isBlankFile(value))
    if (field.type === 'array') {
      if (values.length > 0) input[name] = values
      continue
    }
    const value = values.length > 1 ? values : values[0]
    // O navegador manda '' para campo em branco e 'on' para caixa marcada.
    if (value === undefined || (value === '' && !schema.required?.includes(name))) continue
    input[name] = value === 'on' && field.type === 'boolean' ? true : value
  }
  return input
}

export function parseInput<T extends TObject>(schema: T, input: unknown): ParsedInput<Static<T>> {
  if (typeof input !== 'object' || input === null || Array.isArray(input)) {
    return { ok: false, errors: { '': 'Entrada inválida' } }
  }
  const known =
    input instanceof FormData
      ? fromForm(schema, input)
      : Object.fromEntries(
          Object.keys(schema.properties)
            .filter((key) => Object.hasOwn(input, key))
            .map((key) => [key, Reflect.get(input, key)]),
        )
  const data = Value.Clean(schema, Value.Convert(schema, known))
  if (Value.Check(schema, data)) return { ok: true, data }

  const errors: Record<string, string> = {}
  for (const { path, schema: field } of Value.Errors(schema, data)) {
    errors[path.slice(1).replaceAll('/', '.')] ??= typeof field.error === 'string' ? field.error : 'Valor inválido'
  }
  return { ok: false, errors }
}
