export const ERROR_CODES = {
  // Validation errors (400)
  VALIDATION_ERROR: 'VALIDATION_ERROR',
  INVALID_INPUT: 'INVALID_INPUT',
  MISSING_REQUIRED_FIELD: 'MISSING_REQUIRED_FIELD',
  INVALID_FORMAT: 'INVALID_FORMAT',

  // Authentication errors (401)
  UNAUTHORIZED: 'UNAUTHORIZED',
  INVALID_TOKEN: 'INVALID_TOKEN',
  TOKEN_EXPIRED: 'TOKEN_EXPIRED',
  INVALID_CREDENTIALS: 'INVALID_CREDENTIALS',

  // Authorization errors (403)
  FORBIDDEN: 'FORBIDDEN',
  INSUFFICIENT_PERMISSIONS: 'INSUFFICIENT_PERMISSIONS',
  ACCESS_DENIED: 'ACCESS_DENIED',

  // Not found errors (404)
  NOT_FOUND: 'NOT_FOUND',
  RESOURCE_NOT_FOUND: 'RESOURCE_NOT_FOUND',
  ENDPOINT_NOT_FOUND: 'ENDPOINT_NOT_FOUND',

  // Conflict errors (409)
  CONFLICT: 'CONFLICT',
  RESOURCE_ALREADY_EXISTS: 'RESOURCE_ALREADY_EXISTS',
  DUPLICATE_ENTRY: 'DUPLICATE_ENTRY',

  // Server errors (500)
  INTERNAL_ERROR: 'INTERNAL_ERROR',
  INTERNAL_SERVER_ERROR: 'INTERNAL_SERVER_ERROR',
  DATABASE_ERROR: 'DATABASE_ERROR',
  EXTERNAL_SERVICE_ERROR: 'EXTERNAL_SERVICE_ERROR',

  // Service unavailable (503)
  SERVICE_UNAVAILABLE: 'SERVICE_UNAVAILABLE',
  MAINTENANCE_MODE: 'MAINTENANCE_MODE',
  RATE_LIMIT_EXCEEDED: 'RATE_LIMIT_EXCEEDED',

  // Plugin errors
  PLUGIN_ERROR: 'PLUGIN_ERROR',
  PLUGIN_NOT_FOUND: 'PLUGIN_NOT_FOUND',
  PLUGIN_INITIALIZATION_ERROR: 'PLUGIN_INITIALIZATION_ERROR',

  // Configuration errors
  CONFIG_ERROR: 'CONFIG_ERROR',
  INVALID_CONFIG: 'INVALID_CONFIG',
  MISSING_CONFIG: 'MISSING_CONFIG',

  // Build errors
  BUILD_ERROR: 'BUILD_ERROR',
  COMPILATION_ERROR: 'COMPILATION_ERROR',
  BUNDLING_ERROR: 'BUNDLING_ERROR',
} as const

export type ErrorCode = (typeof ERROR_CODES)[keyof typeof ERROR_CODES]

export const getErrorMessage = (code: ErrorCode): string => {
  const messages: Record<ErrorCode, string> = {
    // Validation errors
    VALIDATION_ERROR: 'Os dados enviados não são válidos',
    INVALID_INPUT: 'Valor inválido',
    MISSING_REQUIRED_FIELD: 'Falta um campo obrigatório',
    INVALID_FORMAT: 'Formato inválido',

    // Authentication errors
    UNAUTHORIZED: 'É preciso entrar na conta',
    INVALID_TOKEN: 'Token de acesso inválido',
    TOKEN_EXPIRED: 'O token de acesso venceu',
    INVALID_CREDENTIALS: 'E-mail ou senha incorretos',

    // Authorization errors
    FORBIDDEN: 'Acesso negado',
    INSUFFICIENT_PERMISSIONS: 'Permissão insuficiente',
    ACCESS_DENIED: 'Acesso negado',

    // Not found errors
    NOT_FOUND: 'Não encontrado',
    RESOURCE_NOT_FOUND: 'O que foi pedido não existe',
    ENDPOINT_NOT_FOUND: 'Esta rota da API não existe',

    // Conflict errors
    CONFLICT: 'Conflito com o que já existe',
    RESOURCE_ALREADY_EXISTS: 'Já existe',
    DUPLICATE_ENTRY: 'Registro repetido',

    // Server errors
    INTERNAL_ERROR: 'Erro interno do servidor',
    INTERNAL_SERVER_ERROR: 'Erro interno do servidor',
    DATABASE_ERROR: 'A operação no banco de dados falhou',
    EXTERNAL_SERVICE_ERROR: 'Erro em um serviço externo',

    // Service unavailable
    SERVICE_UNAVAILABLE: 'Serviço fora do ar no momento',
    MAINTENANCE_MODE: 'Serviço em manutenção',
    RATE_LIMIT_EXCEEDED: 'Limite de pedidos atingido',

    // Plugin errors
    PLUGIN_ERROR: 'Erro em um plugin',
    PLUGIN_NOT_FOUND: 'Plugin não encontrado',
    PLUGIN_INITIALIZATION_ERROR: 'O plugin não conseguiu iniciar',

    // Configuration errors
    CONFIG_ERROR: 'Erro de configuração',
    INVALID_CONFIG: 'Configuração inválida',
    MISSING_CONFIG: 'Falta uma configuração',

    // Build errors
    BUILD_ERROR: 'Erro no build',
    COMPILATION_ERROR: 'A compilação falhou',
    BUNDLING_ERROR: 'O empacotamento falhou',
  }

  return messages[code] || 'Erro desconhecido'
}
