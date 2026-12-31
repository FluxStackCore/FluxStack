import type { InvalidFileType, ValidationError } from 'elysia'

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
  const problems = error.all.map((problem) => {
    const { path, message } = problem as { path?: string; message?: string }
    return `${path || 'root'}: ${message}`
  })
  return new Error(`A resposta da rota não segue o schema dela: ${problems.join('; ')}`)
}

/** Erro com `toResponse()`, o jeito do Elysia de um erro dizer a própria resposta. */
export const hasOwnResponse = (error: unknown): error is Error & { toResponse: () => Response } =>
  error instanceof Error && 'toResponse' in error && typeof error.toResponse === 'function'
