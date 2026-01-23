/**
 * Global error handling middleware
 * Catches all unhandled errors and formats response
 * Never exposes internal errors to clients
 * Includes request ID in all logs for tracing
 */

import type { Request, Response, NextFunction, ErrorRequestHandler } from 'express';
import { logger } from '../utils/logger.js';
import { AppError, isOperationalError, wrapError } from '../utils/errors.js';

/**
 * Express request with optional requestId
 */
interface RequestWithId extends Request {
  requestId?: string;
}

/**
 * Error response format
 */
interface ErrorResponse {
  error: string;
  message: string;
  requestId?: string | undefined;
  field?: string | undefined;
  details?: Record<string, string> | undefined;
}

/**
 * Get the request ID from the request object
 */
function getRequestId(req: RequestWithId): string | undefined {
  return req.requestId ?? req.headers['x-request-id'] as string | undefined;
}

/**
 * Log error with context
 */
function logError(error: Error, req: RequestWithId, statusCode: number): void {
  const requestId = getRequestId(req);
  const logContext = {
    requestId,
    method: req.method,
    path: req.path,
    statusCode,
    userAgent: req.headers['user-agent'],
    ip: req.ip ?? req.socket?.remoteAddress,
  };

  if (isOperationalError(error)) {
    // Operational errors are expected and handled - log as warning
    logger.warn(error.message, { ...logContext, errorCode: (error as AppError).code });
  } else {
    // Programming errors or unknown errors - log with stack trace
    logger.error(error.message, {
      ...logContext,
      stack: error.stack,
      errorName: error.name,
    });
  }
}

/**
 * Build safe error response for client
 * Never expose internal error details
 */
function buildErrorResponse(error: AppError, requestId?: string): ErrorResponse {
  const response: ErrorResponse = {
    error: error.code,
    message: error.message,
  };

  if (requestId) {
    response.requestId = requestId;
  }

  // Include field info for validation errors
  const errorJson = error.toJSON() as { error: string; message: string; field?: string; details?: Record<string, string> };
  if (errorJson.field && typeof errorJson.field === 'string') {
    response.field = errorJson.field;
  }
  if (errorJson.details && typeof errorJson.details === 'object') {
    response.details = errorJson.details;
  }

  return response;
}

/**
 * Generic error message for non-operational errors
 * Used to hide internal implementation details from clients
 */
const GENERIC_ERROR_MESSAGE = 'An unexpected error occurred. Please try again later.';

/**
 * Global error handler middleware
 * Must be registered LAST after all other middleware and routes
 *
 * Features:
 * - Catches all unhandled errors
 * - Logs errors with request context
 * - Returns formatted JSON response
 * - Never exposes internal errors to clients
 * - Includes request ID for tracing
 */
export const errorHandler: ErrorRequestHandler = (
  err: Error,
  req: Request,
  res: Response,
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  _next: NextFunction
): void => {
  const requestWithId = req as RequestWithId;
  const requestId = getRequestId(requestWithId);

  // Wrap unknown errors in AppError
  const appError = wrapError(err);

  // Log the error with context
  logError(err, requestWithId, appError.statusCode);

  // For non-operational errors, use generic message
  let responseError = appError;
  if (!appError.isOperational) {
    responseError = new AppError(GENERIC_ERROR_MESSAGE, 'INTERNAL_ERROR', 500, false);
  }

  // Build and send response
  const response = buildErrorResponse(responseError, requestId);
  res.status(appError.statusCode).json(response);
};

/**
 * 404 Not Found handler for unmatched routes
 * Should be registered after all routes but before error handler
 */
export function notFoundHandler(req: Request, res: Response): void {
  const requestWithId = req as RequestWithId;
  const requestId = getRequestId(requestWithId);

  const response: ErrorResponse = {
    error: 'NOT_FOUND',
    message: `Route ${req.method} ${req.path} not found`,
  };

  if (requestId) {
    response.requestId = requestId;
  }

  logger.warn(`Route not found: ${req.method} ${req.path}`, {
    requestId,
    method: req.method,
    path: req.path,
  });

  res.status(404).json(response);
}

export default errorHandler;
