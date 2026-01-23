/**
 * Custom error classes for API error handling
 * Each error has a code, message, and HTTP status code
 * Internal details are logged but not exposed to clients
 */

/**
 * Base class for all application errors
 * Provides consistent error structure with HTTP status codes
 */
export class AppError extends Error {
  public readonly code: string;
  public readonly statusCode: number;
  public readonly isOperational: boolean;

  constructor(message: string, code: string, statusCode: number, isOperational = true) {
    super(message);
    this.name = this.constructor.name;
    this.code = code;
    this.statusCode = statusCode;
    this.isOperational = isOperational;

    // Capture stack trace (excluding constructor)
    Error.captureStackTrace(this, this.constructor);
  }

  /**
   * Get a safe error response for clients (no internal details)
   */
  toJSON(): { error: string; message: string } {
    return {
      error: this.code,
      message: this.message,
    };
  }
}

/**
 * 400 Bad Request - Invalid input or missing required fields
 */
export class ValidationError extends AppError {
  public readonly field: string | undefined;
  public readonly details: Record<string, string> | undefined;

  constructor(message: string, field?: string, details?: Record<string, string>) {
    super(message, 'VALIDATION_ERROR', 400);
    this.field = field;
    this.details = details;
  }

  override toJSON(): { error: string; message: string; field?: string; details?: Record<string, string> } {
    const base = super.toJSON();
    if (this.field) {
      return { ...base, field: this.field };
    }
    if (this.details) {
      return { ...base, details: this.details };
    }
    return base;
  }
}

/**
 * 401 Unauthorized - Missing or invalid authentication
 */
export class UnauthorizedError extends AppError {
  constructor(message = 'Authentication required') {
    super(message, 'UNAUTHORIZED', 401);
  }
}

/**
 * 403 Forbidden - Authenticated but not authorized
 */
export class ForbiddenError extends AppError {
  constructor(message = 'Access denied') {
    super(message, 'FORBIDDEN', 403);
  }
}

/**
 * 404 Not Found - Resource does not exist
 */
export class NotFoundError extends AppError {
  public readonly resourceType: string | undefined;
  public readonly resourceId: string | undefined;

  constructor(message = 'Resource not found', resourceType?: string, resourceId?: string) {
    super(message, 'NOT_FOUND', 404);
    this.resourceType = resourceType;
    this.resourceId = resourceId;
  }
}

/**
 * 409 Conflict - Resource already exists or state conflict
 */
export class ConflictError extends AppError {
  constructor(message: string) {
    super(message, 'CONFLICT', 409);
  }
}

/**
 * 409 Conflict - Duplicate resource (specific case of conflict)
 */
export class DuplicateError extends AppError {
  public readonly field: string | undefined;

  constructor(message: string, field?: string) {
    super(message, 'DUPLICATE', 409);
    this.field = field;
  }

  override toJSON(): { error: string; message: string; field?: string } {
    const base = super.toJSON();
    if (this.field) {
      return { ...base, field: this.field };
    }
    return base;
  }
}

/**
 * 429 Too Many Requests - Rate limit exceeded
 */
export class RateLimitError extends AppError {
  public readonly retryAfter: number | undefined;

  constructor(message = 'Too many requests', retryAfter?: number) {
    super(message, 'RATE_LIMIT_EXCEEDED', 429);
    this.retryAfter = retryAfter;
  }
}

/**
 * 500 Internal Server Error - Unexpected server error
 * Use for errors that should be logged but details hidden from clients
 */
export class InternalError extends AppError {
  public readonly originalError: Error | undefined;

  constructor(message = 'An unexpected error occurred', originalError?: Error) {
    super(message, 'INTERNAL_ERROR', 500, false);
    this.originalError = originalError;
  }
}

/**
 * 502 Bad Gateway - External service error
 */
export class ExternalServiceError extends AppError {
  public readonly serviceName: string;

  constructor(serviceName: string, message?: string) {
    super(message ?? `External service error: ${serviceName}`, 'EXTERNAL_SERVICE_ERROR', 502);
    this.serviceName = serviceName;
  }
}

/**
 * 503 Service Unavailable - Service temporarily unavailable
 */
export class ServiceUnavailableError extends AppError {
  public readonly retryAfter: number | undefined;

  constructor(message = 'Service temporarily unavailable', retryAfter?: number) {
    super(message, 'SERVICE_UNAVAILABLE', 503);
    this.retryAfter = retryAfter;
  }
}

/**
 * Check if an error is an operational error (expected, can be handled gracefully)
 */
export function isOperationalError(error: Error): boolean {
  if (error instanceof AppError) {
    return error.isOperational;
  }
  return false;
}

/**
 * Wrap an unknown error in an AppError
 * Useful for catch blocks where the error type is unknown
 */
export function wrapError(error: unknown): AppError {
  if (error instanceof AppError) {
    return error;
  }

  if (error instanceof Error) {
    return new InternalError('An unexpected error occurred', error);
  }

  return new InternalError(String(error));
}
