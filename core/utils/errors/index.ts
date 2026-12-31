export interface ErrorMetadata {
  correlationId?: string | undefined
  userId?: string | undefined
  requestId?: string | undefined
  userAgent?: string | undefined
  ip?: string | undefined
  [key: string]: unknown
}

/** Quem monta a resposta é o `onError` do servidor. Sem método `toResponse`: o Elysia o chamaria antes dele, e o erro sairia com 200. */
export class FluxStackError extends Error {
  public readonly code: string
  public readonly statusCode: number
  public readonly context?: unknown
  public readonly timestamp: Date
  public readonly metadata: ErrorMetadata
  public readonly isOperational: boolean
  public readonly userMessage?: string | undefined

  constructor(
    message: string,
    code: string,
    statusCode: number = 500,
    context?: unknown,
    metadata: ErrorMetadata = {},
    isOperational: boolean = true,
    userMessage?: string,
  ) {
    super(message)
    this.name = 'FluxStackError'
    this.code = code
    this.statusCode = statusCode
    this.context = context
    this.timestamp = new Date()
    this.metadata = metadata
    this.isOperational = isOperational
    this.userMessage = userMessage

    // Maintain proper stack trace
    if (Error.captureStackTrace) {
      Error.captureStackTrace(this, FluxStackError)
    }
  }

  /**
   * Format stack trace to string (handles both string and CallSite array)
   */
  private formatStack(): string | undefined {
    if (!this.stack) return undefined

    // If stack is already a string, return it
    if (typeof this.stack === 'string') return this.stack

    // If stack is an array of CallSite objects (Bun), format them
    const stackValue = this.stack as unknown
    if (Array.isArray(stackValue)) {
      return stackValue
        .map(
          (site: {
            getFileName?: () => string
            getLineNumber?: () => number
            getColumnNumber?: () => number
            getFunctionName?: () => string
          }) => {
            try {
              const fileName = site.getFileName?.() || 'unknown'
              const lineNumber = site.getLineNumber?.() || 0
              const columnNumber = site.getColumnNumber?.() || 0
              const functionName = site.getFunctionName?.() || 'anonymous'

              return `    at ${functionName} (${fileName}:${lineNumber}:${columnNumber})`
            } catch {
              return `    at ${String(site)}`
            }
          },
        )
        .join('\n')
    }

    // Fallback: convert to string
    return String(this.stack)
  }

  toJSON() {
    return {
      name: this.name,
      message: this.message,
      code: this.code,
      statusCode: this.statusCode,
      context: this.context,
      timestamp: this.timestamp,
      metadata: this.metadata,
      isOperational: this.isOperational,
      userMessage: this.userMessage,
      stack: this.formatStack(),
    }
  }

  withMetadata(metadata: ErrorMetadata): FluxStackError {
    return new FluxStackError(
      this.message,
      this.code,
      this.statusCode,
      this.context,
      { ...this.metadata, ...metadata },
      this.isOperational,
      this.userMessage,
    )
  }

  withCorrelationId(correlationId: string): FluxStackError {
    return this.withMetadata({ correlationId })
  }
}

// Validation Errors (400)
export class ValidationError extends FluxStackError {
  constructor(message: string, context?: unknown, metadata?: ErrorMetadata) {
    super(message, 'VALIDATION_ERROR', 400, context, metadata, true, 'Confira os dados enviados e tente de novo')
    this.name = 'ValidationError'
  }
}

export class InvalidInputError extends FluxStackError {
  constructor(field: string, value?: unknown, metadata?: ErrorMetadata) {
    super(
      `Valor inválido no campo ${field}`,
      'INVALID_INPUT',
      400,
      { field, value },
      metadata,
      true,
      `O valor enviado em ${field} não é válido`,
    )
    this.name = 'InvalidInputError'
  }
}

export class MissingRequiredFieldError extends FluxStackError {
  constructor(field: string, metadata?: ErrorMetadata) {
    super(
      `Falta o campo obrigatório ${field}`,
      'MISSING_REQUIRED_FIELD',
      400,
      { field },
      metadata,
      true,
      `O campo ${field} é obrigatório`,
    )
    this.name = 'MissingRequiredFieldError'
  }
}

// Authentication Errors (401)
export class UnauthorizedError extends FluxStackError {
  constructor(message: string = 'É preciso entrar na conta', context?: unknown, metadata?: ErrorMetadata) {
    super(message, 'UNAUTHORIZED', 401, context, metadata, true, 'Entre na sua conta para continuar')
    this.name = 'UnauthorizedError'
  }
}

export class InvalidTokenError extends FluxStackError {
  constructor(metadata?: ErrorMetadata) {
    super(
      'Token de acesso inválido',
      'INVALID_TOKEN',
      401,
      undefined,
      metadata,
      true,
      'A sua sessão acabou. Entre de novo',
    )
    this.name = 'InvalidTokenError'
  }
}

export class TokenExpiredError extends FluxStackError {
  constructor(metadata?: ErrorMetadata) {
    super(
      'O token de acesso venceu',
      'TOKEN_EXPIRED',
      401,
      undefined,
      metadata,
      true,
      'A sua sessão acabou. Entre de novo',
    )
    this.name = 'TokenExpiredError'
  }
}

// Authorization Errors (403)
export class ForbiddenError extends FluxStackError {
  constructor(message: string = 'Acesso negado', context?: unknown, metadata?: ErrorMetadata) {
    super(message, 'FORBIDDEN', 403, context, metadata, true, 'Você não tem permissão para acessar isto')
    this.name = 'ForbiddenError'
  }
}

export class InsufficientPermissionsError extends FluxStackError {
  constructor(requiredPermission: string, metadata?: ErrorMetadata) {
    super(
      `Permissão insuficiente: é preciso ter ${requiredPermission}`,
      'INSUFFICIENT_PERMISSIONS',
      403,
      { requiredPermission },
      metadata,
      true,
      'Você não tem a permissão que esta ação exige',
    )
    this.name = 'InsufficientPermissionsError'
  }
}

// Not Found Errors (404)
export class NotFoundError extends FluxStackError {
  constructor(resource: string, context?: unknown, metadata?: ErrorMetadata) {
    super(`${resource}: não encontrado`, 'NOT_FOUND', 404, context, metadata, true, 'O que foi pedido não existe')
    this.name = 'NotFoundError'
  }
}

export class ResourceNotFoundError extends FluxStackError {
  constructor(resourceType: string, identifier: string, metadata?: ErrorMetadata) {
    super(
      `${resourceType} '${identifier}': não encontrado`,
      'RESOURCE_NOT_FOUND',
      404,
      { resourceType, identifier },
      metadata,
      true,
      `Não encontrado: ${resourceType.toLowerCase()}`,
    )
    this.name = 'ResourceNotFoundError'
  }
}

export class EndpointNotFoundError extends FluxStackError {
  constructor(method: string, path: string, metadata?: ErrorMetadata) {
    super(
      `Rota não encontrada: ${method} ${path}`,
      'ENDPOINT_NOT_FOUND',
      404,
      { method, path },
      metadata,
      true,
      'Esta rota da API não existe',
    )
    this.name = 'EndpointNotFoundError'
  }
}

// Conflict Errors (409)
export class ConflictError extends FluxStackError {
  constructor(message: string, context?: unknown, metadata?: ErrorMetadata) {
    super(message, 'CONFLICT', 409, context, metadata, true, 'O pedido entra em conflito com o que já existe')
    this.name = 'ConflictError'
  }
}

export class ResourceAlreadyExistsError extends FluxStackError {
  constructor(resourceType: string, identifier: string, metadata?: ErrorMetadata) {
    super(
      `${resourceType} '${identifier}': já existe`,
      'RESOURCE_ALREADY_EXISTS',
      409,
      { resourceType, identifier },
      metadata,
      true,
      `Já existe: ${resourceType.toLowerCase()}`,
    )
    this.name = 'ResourceAlreadyExistsError'
  }
}

// Rate Limiting Errors (429)
export class RateLimitExceededError extends FluxStackError {
  constructor(limit: number, windowMs: number, metadata?: ErrorMetadata) {
    super(
      `Limite de pedidos atingido: ${limit} a cada ${windowMs} ms`,
      'RATE_LIMIT_EXCEEDED',
      429,
      { limit, windowMs },
      metadata,
      true,
      'Muitos pedidos em pouco tempo. Tente de novo mais tarde',
    )
    this.name = 'RateLimitExceededError'
  }
}

// Server Errors (500)
export class InternalServerError extends FluxStackError {
  constructor(message: string = 'Erro interno do servidor', context?: unknown, metadata?: ErrorMetadata) {
    super(
      message,
      'INTERNAL_SERVER_ERROR',
      500,
      context,
      metadata,
      false,
      'Aconteceu um erro inesperado. Tente de novo mais tarde',
    )
    this.name = 'InternalServerError'
  }
}

export class DatabaseError extends FluxStackError {
  constructor(operation: string, details?: unknown, metadata?: ErrorMetadata) {
    super(
      `A operação no banco de dados falhou: ${operation}`,
      'DATABASE_ERROR',
      500,
      { operation, details },
      metadata,
      false,
      'Erro no banco de dados. Tente de novo mais tarde',
    )
    this.name = 'DatabaseError'
  }
}

export class ExternalServiceError extends FluxStackError {
  constructor(service: string, details?: unknown, metadata?: ErrorMetadata) {
    super(
      `Erro no serviço externo ${service}`,
      'EXTERNAL_SERVICE_ERROR',
      500,
      { service, details },
      metadata,
      false,
      'Um serviço externo está fora do ar. Tente de novo mais tarde',
    )
    this.name = 'ExternalServiceError'
  }
}

// Service Unavailable Errors (503)
export class ServiceUnavailableError extends FluxStackError {
  constructor(message: string = 'Serviço fora do ar', context?: unknown, metadata?: ErrorMetadata) {
    super(
      message,
      'SERVICE_UNAVAILABLE',
      503,
      context,
      metadata,
      true,
      'O serviço está fora do ar no momento. Tente de novo mais tarde',
    )
    this.name = 'ServiceUnavailableError'
  }
}

export class MaintenanceModeError extends FluxStackError {
  constructor(estimatedDuration?: string, metadata?: ErrorMetadata) {
    super(
      'Serviço em manutenção',
      'MAINTENANCE_MODE',
      503,
      { estimatedDuration },
      metadata,
      true,
      estimatedDuration
        ? `O serviço está em manutenção. Previsão de volta: ${estimatedDuration}`
        : 'O serviço está em manutenção. Tente de novo mais tarde',
    )
    this.name = 'MaintenanceModeError'
  }
}

// Plugin Errors
export class PluginError extends FluxStackError {
  constructor(pluginName: string, message: string, context?: Record<string, unknown>, metadata?: ErrorMetadata) {
    super(
      `Erro no plugin ${pluginName}: ${message}`,
      'PLUGIN_ERROR',
      500,
      { pluginName, ...context },
      metadata,
      false,
      'Erro em um plugin. Se continuar, avise o suporte',
    )
    this.name = 'PluginError'
  }
}

export class PluginNotFoundError extends FluxStackError {
  constructor(pluginName: string, metadata?: ErrorMetadata) {
    super(
      `Plugin não encontrado: ${pluginName}`,
      'PLUGIN_NOT_FOUND',
      404,
      { pluginName },
      metadata,
      true,
      `O plugin '${pluginName}' não está disponível`,
    )
    this.name = 'PluginNotFoundError'
  }
}

// Configuration Errors
export class ConfigError extends FluxStackError {
  constructor(message: string, context?: unknown, metadata?: ErrorMetadata) {
    super(
      `Erro de configuração: ${message}`,
      'CONFIG_ERROR',
      500,
      context,
      metadata,
      false,
      'Erro de configuração. Confira as configurações',
    )
    this.name = 'ConfigError'
  }
}

export class InvalidConfigError extends FluxStackError {
  constructor(field: string, value?: unknown, metadata?: ErrorMetadata) {
    super(
      `Configuração inválida no campo ${field}`,
      'INVALID_CONFIG',
      500,
      { field, value },
      metadata,
      false,
      'Configuração inválida. Confira as configurações',
    )
    this.name = 'InvalidConfigError'
  }
}

// Build Errors
export class BuildError extends FluxStackError {
  constructor(message: string, context?: unknown, metadata?: ErrorMetadata) {
    super(`Erro no build: ${message}`, 'BUILD_ERROR', 500, context, metadata, false, 'Erro no build')
    this.name = 'BuildError'
  }
}

export class CompilationError extends FluxStackError {
  constructor(file: string, details?: unknown, metadata?: ErrorMetadata) {
    super(
      `A compilação falhou no arquivo ${file}`,
      'COMPILATION_ERROR',
      500,
      { file, details },
      metadata,
      false,
      'A compilação falhou',
    )
    this.name = 'CompilationError'
  }
}

// Utility functions for error handling
export const isFluxStackError = (error: unknown): error is FluxStackError => {
  return error instanceof FluxStackError
}

export const isOperationalError = (error: unknown): boolean => {
  return isFluxStackError(error) && error.isOperational
}

export const createErrorFromCode = (
  code: string,
  message?: string,
  context?: Record<string, unknown>,
  metadata?: ErrorMetadata,
): FluxStackError => {
  const str = (val: unknown, fallback: string): string => (typeof val === 'string' ? val : fallback)
  const num = (val: unknown, fallback: number): number => (typeof val === 'number' ? val : fallback)

  switch (code) {
    case 'VALIDATION_ERROR':
      return new ValidationError(message || 'Os dados enviados não são válidos', context, metadata)
    case 'INVALID_INPUT':
      return new InvalidInputError(str(context?.field, 'desconhecido'), context?.value, metadata)
    case 'MISSING_REQUIRED_FIELD':
      return new MissingRequiredFieldError(str(context?.field, 'desconhecido'), metadata)
    case 'UNAUTHORIZED':
      return new UnauthorizedError(message, context, metadata)
    case 'INVALID_TOKEN':
      return new InvalidTokenError(metadata)
    case 'TOKEN_EXPIRED':
      return new TokenExpiredError(metadata)
    case 'FORBIDDEN':
      return new ForbiddenError(message, context, metadata)
    case 'INSUFFICIENT_PERMISSIONS':
      return new InsufficientPermissionsError(str(context?.requiredPermission, 'desconhecido'), metadata)
    case 'NOT_FOUND':
      return new NotFoundError(str(context?.resource, 'Recurso'), context, metadata)
    case 'RESOURCE_NOT_FOUND':
      return new ResourceNotFoundError(
        str(context?.resourceType, 'Recurso'),
        str(context?.identifier, 'desconhecido'),
        metadata,
      )
    case 'ENDPOINT_NOT_FOUND':
      return new EndpointNotFoundError(str(context?.method, 'GET'), str(context?.path, '/unknown'), metadata)
    case 'CONFLICT':
      return new ConflictError(message || 'Conflito com o que já existe', context, metadata)
    case 'RESOURCE_ALREADY_EXISTS':
      return new ResourceAlreadyExistsError(
        str(context?.resourceType, 'Recurso'),
        str(context?.identifier, 'desconhecido'),
        metadata,
      )
    case 'RATE_LIMIT_EXCEEDED':
      return new RateLimitExceededError(num(context?.limit, 100), num(context?.windowMs, 60000), metadata)
    case 'INTERNAL_SERVER_ERROR':
      return new InternalServerError(message, context, metadata)
    case 'DATABASE_ERROR':
      return new DatabaseError(str(context?.operation, 'desconhecido'), context?.details, metadata)
    case 'EXTERNAL_SERVICE_ERROR':
      return new ExternalServiceError(str(context?.service, 'desconhecido'), context?.details, metadata)
    case 'SERVICE_UNAVAILABLE':
      return new ServiceUnavailableError(message, context, metadata)
    case 'MAINTENANCE_MODE':
      return new MaintenanceModeError(
        typeof context?.estimatedDuration === 'string' ? context.estimatedDuration : undefined,
        metadata,
      )
    case 'PLUGIN_ERROR':
      return new PluginError(
        str(context?.pluginName, 'desconhecido'),
        message || 'Erro em um plugin',
        context,
        metadata,
      )
    case 'PLUGIN_NOT_FOUND':
      return new PluginNotFoundError(str(context?.pluginName, 'desconhecido'), metadata)
    case 'CONFIG_ERROR':
      return new ConfigError(message || 'Erro de configuração', context, metadata)
    case 'INVALID_CONFIG':
      return new InvalidConfigError(str(context?.field, 'desconhecido'), context?.value, metadata)
    case 'BUILD_ERROR':
      return new BuildError(message || 'Erro no build', context, metadata)
    case 'COMPILATION_ERROR':
      return new CompilationError(str(context?.file, 'desconhecido'), context?.details, metadata)
    default:
      return new FluxStackError(message || 'Erro desconhecido', code, 500, context, metadata)
  }
}

export const wrapError = (error: Error, metadata?: ErrorMetadata): FluxStackError => {
  if (isFluxStackError(error)) {
    return metadata ? error.withMetadata(metadata) : error
  }

  // Detect Elysia validation errors (thrown by TypeBox schema validation)
  const errorWithStatus = error as Error & { status?: number }
  if (
    error.constructor?.name === 'ValidationError' ||
    error.constructor?.name === 'TransformDecodeError' ||
    (typeof errorWithStatus.status === 'number' && errorWithStatus.status >= 400 && errorWithStatus.status < 500)
  ) {
    const status = errorWithStatus.status ?? 422
    const message = error.message || 'Os dados enviados não são válidos'
    return new ValidationError(message, { originalError: error.name, status }, metadata)
  }

  return new InternalServerError(error.message, { originalError: error.name }, metadata)
}

// Re-export error codes for convenience
export { ERROR_CODES, type ErrorCode, getErrorMessage } from './codes'
