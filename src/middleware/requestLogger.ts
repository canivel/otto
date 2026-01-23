/**
 * Request logging middleware
 * Logs all incoming requests with timing information
 * Adds request ID to all requests for tracing
 */

import type { Request, Response, NextFunction } from 'express';
import { logger, generateRequestId, createRequestLogger } from '../utils/logger.js';
import type winston from 'winston';

/**
 * Express request extended with request ID and logger
 */
export interface RequestWithLogger extends Request {
  requestId: string;
  log: winston.Logger;
}

/**
 * Skip logging for these paths (health checks, etc.)
 */
const SKIP_PATHS = new Set(['/health', '/health/ready', '/health/live', '/favicon.ico']);

/**
 * Redact sensitive headers from logs
 */
const REDACTED_HEADERS = new Set([
  'authorization',
  'cookie',
  'x-api-key',
  'x-auth-token',
]);

/**
 * Get safe headers for logging (redact sensitive values)
 */
function getSafeHeaders(headers: Request['headers']): Record<string, string | string[] | undefined> {
  const safe: Record<string, string | string[] | undefined> = {};
  for (const [key, value] of Object.entries(headers)) {
    if (REDACTED_HEADERS.has(key.toLowerCase())) {
      safe[key] = '[REDACTED]';
    } else {
      safe[key] = value;
    }
  }
  return safe;
}

/**
 * Format response time in human-readable format
 */
function formatDuration(ms: number): string {
  if (ms < 1) {
    return `${(ms * 1000).toFixed(0)}us`;
  }
  if (ms < 1000) {
    return `${ms.toFixed(0)}ms`;
  }
  return `${(ms / 1000).toFixed(2)}s`;
}

/**
 * Get status code color category for logging
 */
function getStatusCategory(statusCode: number): 'success' | 'redirect' | 'clientError' | 'serverError' {
  if (statusCode < 300) return 'success';
  if (statusCode < 400) return 'redirect';
  if (statusCode < 500) return 'clientError';
  return 'serverError';
}

/**
 * Request logging middleware
 * Adds request ID and logs request/response
 *
 * Features:
 * - Generates unique request ID for tracing
 * - Attaches child logger with request ID
 * - Logs request start and completion
 * - Measures and logs response time
 * - Skips health check endpoints
 */
export function requestLogger(req: Request, res: Response, next: NextFunction): void {
  // Skip logging for certain paths
  if (SKIP_PATHS.has(req.path)) {
    next();
    return;
  }

  const requestWithLogger = req as RequestWithLogger;

  // Generate or use existing request ID
  const requestId = (req.headers['x-request-id'] as string) ?? generateRequestId();
  requestWithLogger.requestId = requestId;

  // Create child logger with request ID
  requestWithLogger.log = createRequestLogger(requestId);

  // Set request ID header for client tracing
  res.setHeader('x-request-id', requestId);

  // Record start time
  const startTime = process.hrtime.bigint();

  // Log request start
  const requestContext = {
    requestId,
    method: req.method,
    path: req.path,
    query: Object.keys(req.query).length > 0 ? req.query : undefined,
    ip: req.ip ?? req.socket?.remoteAddress,
    userAgent: req.headers['user-agent'],
  };

  // Log at http level (lower than info)
  logger.http(`--> ${req.method} ${req.path}`, requestContext);

  // Capture response finish
  res.on('finish', () => {
    const endTime = process.hrtime.bigint();
    const durationNs = endTime - startTime;
    const durationMs = Number(durationNs) / 1_000_000;

    const responseContext = {
      requestId,
      method: req.method,
      path: req.path,
      statusCode: res.statusCode,
      duration: formatDuration(durationMs),
      durationMs: Math.round(durationMs),
      contentLength: res.getHeader('content-length'),
    };

    const statusCategory = getStatusCategory(res.statusCode);

    // Log based on status
    if (statusCategory === 'serverError') {
      logger.error(`<-- ${req.method} ${req.path} ${res.statusCode}`, responseContext);
    } else if (statusCategory === 'clientError') {
      logger.warn(`<-- ${req.method} ${req.path} ${res.statusCode}`, responseContext);
    } else {
      logger.http(`<-- ${req.method} ${req.path} ${res.statusCode}`, responseContext);
    }
  });

  next();
}

/**
 * Verbose request logging middleware
 * Use in development for more detailed logging including headers
 */
export function verboseRequestLogger(req: Request, res: Response, next: NextFunction): void {
  // Skip logging for certain paths
  if (SKIP_PATHS.has(req.path)) {
    next();
    return;
  }

  const requestWithLogger = req as RequestWithLogger;

  // Generate or use existing request ID
  const requestId = (req.headers['x-request-id'] as string) ?? generateRequestId();
  requestWithLogger.requestId = requestId;
  requestWithLogger.log = createRequestLogger(requestId);

  res.setHeader('x-request-id', requestId);

  const startTime = process.hrtime.bigint();

  // Log request with headers
  logger.debug(`--> ${req.method} ${req.path}`, {
    requestId,
    method: req.method,
    path: req.path,
    query: req.query,
    headers: getSafeHeaders(req.headers),
    ip: req.ip ?? req.socket?.remoteAddress,
  });

  res.on('finish', () => {
    const endTime = process.hrtime.bigint();
    const durationMs = Number(endTime - startTime) / 1_000_000;

    logger.debug(`<-- ${req.method} ${req.path} ${res.statusCode}`, {
      requestId,
      statusCode: res.statusCode,
      duration: formatDuration(durationMs),
      responseHeaders: {
        'content-type': res.getHeader('content-type'),
        'content-length': res.getHeader('content-length'),
      },
    });
  });

  next();
}

export default requestLogger;
