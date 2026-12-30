import type { ValidationError } from 'elysia'

/**
 * Corpo do 422: o campo e o motivo, sem o que a pessoa enviou. O padrão do Elysia devolve o corpo
 * inteiro (com a senha) e, em produção, só ele: nem o campo nem o motivo.
 */
export function validationResponse(error: Pick<ValidationError, 'all' | 'customError' | 'type'>) {
  const problems = error.all.map((problem) => {
    const { path, message, summary } = problem as { path?: string; message?: string; summary?: string }
    return { property: path || 'root', message, summary: summary ?? message }
  })
  const [first] = problems
  // `error` do schema: um texto, ou um objeto do próprio app, que vai inteiro.
  const own = error.customError as unknown
  const custom = typeof own === 'string' ? own : undefined
  return {
    success: false as const,
    error: custom ?? first?.summary ?? 'Invalid data',
    type: 'validation' as const,
    on: error.type,
    ...first,
    ...(custom !== undefined && { message: custom }),
    ...(typeof own === 'object' && own),
    errors: problems,
  }
}
