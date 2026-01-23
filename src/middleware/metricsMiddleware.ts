/**
 * Metrics middleware
 * Automatically tracks request count, latency, and errors for Prometheus
 */

import { Request, Response, NextFunction } from 'express';
import {
  httpRequestsTotal,
  httpRequestDuration,
  httpRequestErrors,
  activeConnections,
} from '../services/metricsService.js';

/**
 * Normalize route path for metrics labels
 * Replaces dynamic segments with placeholders to prevent high cardinality
 */
function normalizeRoutePath(req: Request): string {
  const route = req.route as { path?: string } | undefined;
  if (route?.path) {
    const basePath = req.baseUrl || '';
    const routePath = route.path;
    return `${basePath}${routePath}`;
  }

  const path = req.path || '/';

  return path
    .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, ':id')
    .replace(/\/\d+/g, '/:id')
    .replace(/US-\d+/gi, ':storyId');
}

/**
 * Metrics middleware
 * Tracks request count, duration, and errors
 */
export function metricsMiddleware(
  req: Request,
  res: Response,
  next: NextFunction
): void {
  if (req.path === '/metrics') {
    next();
    return;
  }

  activeConnections.inc();

  const startTime = process.hrtime.bigint();

  const originalEnd = res.end.bind(res);

  res.end = function (
    this: Response,
    chunk?: Buffer | string | (() => void),
    encodingOrCallback?: BufferEncoding | (() => void),
    callback?: () => void
  ): Response {
    const endTime = process.hrtime.bigint();
    const durationNs = Number(endTime - startTime);
    const durationSeconds = durationNs / 1e9;

    const route = normalizeRoutePath(req);
    const method = req.method;
    const statusCode = res.statusCode.toString();

    httpRequestsTotal.labels(method, route, statusCode).inc();
    httpRequestDuration.labels(method, route, statusCode).observe(durationSeconds);

    if (res.statusCode >= 400) {
      const errorType = res.statusCode >= 500 ? 'server_error' : 'client_error';
      httpRequestErrors.labels(method, route, errorType).inc();
    }

    activeConnections.dec();

    if (typeof chunk === 'function') {
      return originalEnd(chunk);
    } else if (typeof encodingOrCallback === 'function') {
      return originalEnd(chunk, encodingOrCallback);
    } else if (chunk !== undefined && encodingOrCallback !== undefined) {
      return originalEnd(chunk, encodingOrCallback, callback);
    } else if (chunk !== undefined) {
      return originalEnd(chunk);
    } else {
      return originalEnd();
    }
  } as typeof res.end;

  next();
}
