/**
 * Error Handling Middleware
 * Core FluxStack error handling infrastructure
 */

// Express types - these should be provided by the framework user
export interface Request {
  url: string
  method: string
  ip?: string
  [key: string]: unknown
}

export interface Response {
  status: (code: number) => Response
  json: (data: unknown) => Response
  [key: string]: unknown
}

export interface NextFunction {
  (error?: unknown): void
}
import type { Logger } from '@core/utils/logger/index'

export interface ErrorHandlingOptions {
  logger?: Logger
  includeStack?: boolean
  customErrorHandler?: (error: Error, req: Request, res: Response) => void
}

export interface FluxStackError extends Error {
  statusCode?: number
  code?: string | undefined
  details?: unknown
}

/**
 * Global error handling middleware
 */
export function errorHandlingMiddleware(options: ErrorHandlingOptions = {}) {
  const { logger, includeStack = false, customErrorHandler } = options

  return (error: FluxStackError, req: Request, res: Response, _next: NextFunction) => {
    // Log the error
    if (logger) {
      logger.error('Request error', {
        error: error.message,
        stack: error.stack,
        url: req.url,
        method: req.method,
        statusCode: error.statusCode || 500,
      })
    }

    // Custom error handler
    if (customErrorHandler) {
      try {
        customErrorHandler(error, req, res)
        return
      } catch (handlerError) {
        if (logger) {
          logger.error('Custom error handler failed', { error: handlerError })
        }
      }
    }

    // Default error response
    const statusCode = error.statusCode || 500
    const errorBody: Record<string, unknown> = {
      message: error.message || 'Internal Server Error',
      code: error.code || 'INTERNAL_ERROR',
      statusCode,
    }

    // Include stack trace in development
    if (includeStack && error.stack) {
      errorBody.stack = error.stack
    }

    // Include additional details if available
    if (error.details) {
      errorBody.details = error.details
    }

    const response = { error: errorBody }

    res.status(statusCode).json(response)
  }
}

/**
 * 404 Not Found middleware
 */
export function notFoundMiddleware(options: { logger?: Logger } = {}) {
  const { logger } = options

  return (req: Request, res: Response, _next: NextFunction) => {
    if (logger) {
      logger.warn('Route not found', {
        url: req.url,
        method: req.method,
        ip: req.ip,
      })
    }

    res.status(404).json({
      error: {
        message: 'Route not found',
        code: 'NOT_FOUND',
        statusCode: 404,
        path: req.url,
        method: req.method,
      },
    })
  }
}

/**
 * Create a FluxStack error
 */
export function createError(
  message: string,
  statusCode: number = 500,
  code?: string,
  details?: unknown,
): FluxStackError {
  const error = new Error(message) as FluxStackError
  error.statusCode = statusCode
  error.code = code
  error.details = details
  return error
}

/**
 * Async error wrapper
 */
export function asyncHandler(fn: (req: Request, res: Response, next: NextFunction) => unknown) {
  return (req: Request, res: Response, next: NextFunction) => {
    Promise.resolve(fn(req, res, next)).catch(next)
  }
}
