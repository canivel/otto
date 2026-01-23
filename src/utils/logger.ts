/**
 * Winston logger configuration
 * Logs to console in development, JSON in production
 * Includes request ID for tracing
 */

import winston from 'winston';
import { randomUUID } from 'crypto';

const { combine, timestamp, printf, json, colorize, errors } = winston.format;

/**
 * Custom format for development console output
 */
const devFormat = printf(({ level, message, timestamp, requestId, ...meta }) => {
  const reqIdStr = requestId ? ` [${String(requestId)}]` : '';
  const metaStr = Object.keys(meta).length > 0 ? ` ${JSON.stringify(meta)}` : '';
  return `${String(timestamp)} ${String(level)}${reqIdStr}: ${String(message)}${metaStr}`;
});

/**
 * Create Winston logger instance
 * Uses colorized console output in development
 * Uses JSON format in production for log aggregation
 */
function createLogger(): winston.Logger {
  const isProduction = process.env['NODE_ENV'] === 'production';
  const isTest = process.env['NODE_ENV'] === 'test';

  const logger = winston.createLogger({
    level: isTest ? 'error' : (process.env['LOG_LEVEL'] ?? 'info'),
    defaultMeta: { service: 'otto-cloud' },
    format: combine(
      errors({ stack: true }),
      timestamp({ format: 'YYYY-MM-DD HH:mm:ss' })
    ),
    transports: [],
  });

  if (isProduction) {
    // Production: JSON format for log aggregation
    logger.add(
      new winston.transports.Console({
        format: combine(
          timestamp(),
          json()
        ),
      })
    );
  } else if (!isTest) {
    // Development: colorized console output
    logger.add(
      new winston.transports.Console({
        format: combine(
          colorize({ all: true }),
          timestamp({ format: 'YYYY-MM-DD HH:mm:ss' }),
          devFormat
        ),
      })
    );
  } else {
    // Test: silent unless LOG_LEVEL is set
    if (process.env['LOG_LEVEL']) {
      logger.add(
        new winston.transports.Console({
          format: combine(
            timestamp({ format: 'YYYY-MM-DD HH:mm:ss' }),
            devFormat
          ),
        })
      );
    }
  }

  return logger;
}

/**
 * Main logger instance
 */
export const logger = createLogger();

/**
 * Generate a unique request ID
 */
export function generateRequestId(): string {
  return randomUUID().split('-')[0] ?? randomUUID().substring(0, 8);
}

/**
 * Create a child logger with request ID
 * Use this in request handlers to include request ID in all logs
 */
export function createRequestLogger(requestId: string): winston.Logger {
  return logger.child({ requestId });
}

/**
 * Log levels available:
 * - error: Error conditions
 * - warn: Warning conditions
 * - info: Informational messages
 * - http: HTTP request logs
 * - verbose: More detailed informational messages
 * - debug: Debug-level messages
 * - silly: Trace-level messages
 */
export type LogLevel = 'error' | 'warn' | 'info' | 'http' | 'verbose' | 'debug' | 'silly';

export default logger;
