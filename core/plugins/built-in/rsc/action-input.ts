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
 * a ação com qualquer valor. Só o que está no schema chega em `data`, já no tipo que ele diz: `t.Numeric()` é um número,
 * `t.Date()` é uma data e `t.Files()` é uma lista.
 */
import { Kind, TransformKind, Type, type StaticDecode, type TObject, type TSchema } from '@sinclair/typebox'
import { HasTransform, TransformDecodeError, Value } from '@sinclair/typebox/value'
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
    const checked = value === 'on' && !Value.Check(field, value) && Value.Check(field, true)
    input[name] = checked ? true : value
  }
  return input
}

type Report = (field: TSchema, path: string) => void

/** Lista de opções com números: o formulário manda '2' para `t.UnionEnum([1, 2])`. */
function enumOption(field: TSchema, value: unknown): unknown {
  if (field[Kind] !== 'UnionEnum' || typeof value !== 'string' || !Array.isArray(field.enum)) return value
  const options: unknown[] = field.enum
  return options.includes(value) ? value : (options.find((option) => String(option) === value) ?? value)
}

/**
 * O valor no tipo do schema; o que não serve vai para `report`, e o resultado não é usado.
 *
 * Os tipos do Elysia que leem texto (`t.Numeric`, `t.Integer`, `t.Date`, `t.BooleanString`...) são um `Transform`: aceitam
 * qualquer texto com o formato certo e só conferem o limite (`minimum`) ao converter. Por isso não basta o `Check`.
 */
function read(field: TSchema, value: unknown, path: string, report: Report): unknown {
  if (!HasTransform(field, [])) {
    const data = Value.Clean(field, Value.Convert(field, enumOption(field, value)))
    for (const error of Value.Errors(field, data)) report(error.schema, path + error.path)
    return data
  }
  if (!(TransformKind in field) && field.type === 'object') {
    if (typeof value !== 'object' || value === null || Array.isArray(value)) return report(field, path)
    return readFields(field as TObject, value, path, report)
  }
  if (!(TransformKind in field) && field.type === 'array') {
    // O tamanho da lista aqui; cada item, com o schema dele.
    if (!Array.isArray(value) || !Value.Check({ ...field, items: Type.Any() }, value)) return report(field, path)
    return value.map((item, i) => read(field.items as TSchema, item, `${path}/${i}`, report))
  }
  // Sem `Convert`: ele cortaria '1.5' para 1 em `t.Integer()`.
  if (!Value.Check(field, value)) return report(field, path)
  try {
    const data: unknown = Value.Decode(field, value)
    if (typeof data === 'number' && !Number.isFinite(data)) return report(field, path)
    // Objeto ou lista que veio em JSON: tira o que não está no schema.
    return field.elysiaMeta === 'ObjectString' || field.elysiaMeta === 'ArrayString' ? Value.Clean(field, data) : data
  } catch (error) {
    if (!(error instanceof TransformDecodeError)) throw error
    return report(field, path)
  }
}

function readFields(schema: TObject, input: object, path: string, report: Report): Record<string, unknown> {
  const data: Record<string, unknown> = {}
  for (const [name, field] of Object.entries<TSchema>(schema.properties)) {
    const value: unknown = Object.hasOwn(input, name) ? Reflect.get(input, name) : undefined
    if (value !== undefined) data[name] = read(field, value, `${path}/${name}`, report)
    else if (schema.required?.includes(name)) report(field, `${path}/${name}`)
  }
  return data
}

export function parseInput<T extends TObject>(schema: T, input: unknown): ParsedInput<StaticDecode<T>> {
  if (typeof input !== 'object' || input === null || Array.isArray(input)) {
    return { ok: false, errors: { '': 'Entrada inválida' } }
  }
  const errors: Record<string, string> = {}
  const data = readFields(schema, input instanceof FormData ? fromForm(schema, input) : input, '', (field, path) => {
    errors[path.slice(1).replaceAll('/', '.')] ??= typeof field.error === 'string' ? field.error : 'Valor inválido'
  })
  return Object.keys(errors).length > 0 ? { ok: false, errors } : { ok: true, data: data as StaticDecode<T> }
}
