import type { InvalidFileType, ValidationError } from 'elysia'
import { ValueErrorType as E } from '@sinclair/typebox/errors'

interface Problem {
  type?: number
  path?: string
  message?: string
  summary?: string
  value?: unknown
  schema?: Record<string, unknown>
}

const count = (n: unknown, one: string, many: string) => `${n} ${n === 1 ? one : many}`

/** O motivo em português, pelo tipo do erro do TypeBox. O que não está aqui fica com o texto do Elysia. */
function reason({ type, value, schema = {} }: Problem): string | undefined {
  if (type === E.ObjectAdditionalProperties) return 'campo que a rota não aceita'
  if (type === E.ObjectRequiredProperty || (value === undefined && type !== E.Undefined)) return 'campo obrigatório'
  switch (type) {
    case E.String:
      return 'precisa ser um texto'
    case E.StringMinLength:
      return `precisa ter pelo menos ${count(schema.minLength, 'caractere', 'caracteres')}`
    case E.StringMaxLength:
      return `pode ter no máximo ${count(schema.maxLength, 'caractere', 'caracteres')}`
    case E.StringPattern:
      return 'não está no formato esperado'
    case E.StringFormat:
      return schema.format === 'email' ? 'precisa ser um e-mail válido' : `precisa estar no formato ${schema.format}`
    case E.Number:
      return 'precisa ser um número'
    case E.Integer:
      return 'precisa ser um número inteiro'
    case E.NumberMinimum:
    case E.IntegerMinimum:
      return `precisa ser ${schema.minimum} ou mais`
    case E.NumberMaximum:
    case E.IntegerMaximum:
      return `precisa ser ${schema.maximum} ou menos`
    case E.NumberExclusiveMinimum:
    case E.IntegerExclusiveMinimum:
      return `precisa ser maior que ${schema.exclusiveMinimum}`
    case E.NumberExclusiveMaximum:
    case E.IntegerExclusiveMaximum:
      return `precisa ser menor que ${schema.exclusiveMaximum}`
    case E.NumberMultipleOf:
    case E.IntegerMultipleOf:
      return `precisa ser múltiplo de ${schema.multipleOf}`
    case E.Boolean:
      return 'precisa ser true ou false'
    case E.Date:
      return 'precisa ser uma data'
    case E.Null:
      return 'precisa ser null'
    case E.Object:
      return 'precisa ser um objeto'
    case E.Array:
      return 'precisa ser uma lista'
    case E.ArrayMinItems:
      return `precisa ter pelo menos ${count(schema.minItems, 'item', 'itens')}`
    case E.ArrayMaxItems:
      return `pode ter no máximo ${count(schema.maxItems, 'item', 'itens')}`
    case E.Literal:
      return `precisa ser ${schema.const}`
    case E.Union: {
      const options = Array.isArray(schema.anyOf) ? schema.anyOf.map((option: { const?: unknown }) => option.const) : []
      return options.length > 0 && !options.includes(undefined)
        ? `precisa ser um destes: ${options.join(', ')}`
        : 'não é um dos valores aceitos'
    }
  }
  return undefined
}

/** `/itens/0/id` vira `itens.0.id: precisa ser um número`. */
function inPortuguese(problem: Problem): { message: string | undefined; summary: string | undefined } {
  const text = reason(problem)
  if (!text) return { message: problem.message, summary: problem.summary ?? problem.message }
  const field = (problem.path ?? '').slice(1).replaceAll('/', '.')
  return { message: text[0]?.toUpperCase() + text.slice(1), summary: field ? `${field}: ${text}` : text }
}

/**
 * Corpo do 422: o campo e o motivo, sem o que a pessoa enviou. O padrão do Elysia devolve o corpo
 * inteiro (com a senha) e, em produção, só ele: nem o campo nem o motivo.
 */
export function validationResponse(error: Pick<ValidationError, 'all' | 'customError' | 'type'>) {
  const problems = error.all.map((problem) => {
    const found = problem as Problem
    return { property: found.path || 'root', ...inPortuguese(found) }
  })
  const [first] = problems
  // `error` do schema: um texto, ou um objeto do próprio app, que vai inteiro.
  const own = error.customError as unknown
  const custom = typeof own === 'string' ? own : undefined
  return {
    success: false as const,
    error: custom ?? first?.summary ?? 'Dados inválidos',
    type: 'validation' as const,
    on: error.type,
    ...first,
    ...(custom !== undefined && { message: custom }),
    ...(typeof own === 'object' && own),
    errors: problems,
  }
}

/** O mesmo formato, para o arquivo cujo conteúdo não é do tipo pedido (`t.File({ type })`). */
export function fileTypeResponse({ property, expected }: Pick<InvalidFileType, 'property' | 'expected'>) {
  const message = `O arquivo precisa ser do tipo ${[expected].flat().join(', ')}`
  const problem = { property: `/${property.replace(/^body\./, '').replaceAll('.', '/')}`, message, summary: message }
  return {
    success: false as const,
    error: message,
    type: 'validation' as const,
    on: 'body' as const,
    ...problem,
    errors: [problem],
  }
}

/** 404 e corpo que não se lê. O texto de um `throw new NotFoundError('Produto esgotado')` é mantido. */
export function elysiaErrorResponse(code: 'NOT_FOUND' | 'PARSE', { message }: { message: string }, request: Request) {
  const json = request.headers.get('content-type')?.includes('json')
  const parse = json ? 'O corpo do pedido não é um JSON válido' : 'Não foi possível ler o corpo do pedido'
  const missing = message === code ? 'Esta rota não existe' : message
  return { success: false as const, error: code, message: code === 'PARSE' ? parse : missing }
}

/** Para o log e o `onError`: o campo e o motivo, sem o valor, que é justo o que o schema não deixou sair. */
export function responseSchemaError(error: Pick<ValidationError, 'all'>): Error {
  const problems = error.all.map((problem) => inPortuguese(problem as Problem).summary)
  return new Error(`A resposta da rota não segue o schema dela: ${problems.join('; ')}`)
}

/** Erro com `toResponse()`, o jeito do Elysia de um erro dizer a própria resposta. */
export const hasOwnResponse = (error: unknown): error is Error & { toResponse: () => Response } =>
  error instanceof Error && 'toResponse' in error && typeof error.toResponse === 'function'
