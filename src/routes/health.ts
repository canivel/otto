/**
 * Health check and monitoring endpoints
 * Provides health, readiness, and liveness checks for Kubernetes and load balancers
 */

import { Router, Request, Response } from 'express';
import { healthCheck as dbHealthCheck } from '../db/index.js';
import { config } from '../config/index.js';
import { Redis } from 'ioredis';
import { getCoreApi } from '../services/k8sService.js';
import { logger } from '../utils/logger.js';

const router = Router();

// Server start time for uptime calculation
const serverStartTime = Date.now();

// Timeout for health checks to prevent hanging (5 seconds)
const HEALTH_CHECK_TIMEOUT = 5000;

/**
 * Get package version from package.json
 */
function getVersion(): string {
  return process.env['APP_VERSION'] ?? '0.3.0';
}

/**
 * Calculate server uptime in seconds
 */
function getUptimeSeconds(): number {
  return Math.floor((Date.now() - serverStartTime) / 1000);
}

/**
 * Format uptime as human-readable string
 */
function formatUptime(seconds: number): string {
  const days = Math.floor(seconds / 86400);
  const hours = Math.floor((seconds % 86400) / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const secs = seconds % 60;

  const parts: string[] = [];
  if (days > 0) parts.push(`${days}d`);
  if (hours > 0) parts.push(`${hours}h`);
  if (minutes > 0) parts.push(`${minutes}m`);
  parts.push(`${secs}s`);

  return parts.join(' ');
}

/**
 * Wrap a promise with a timeout
 */
async function withTimeout<T>(
  promise: Promise<T>,
  timeoutMs: number,
  errorMessage: string
): Promise<T> {
  let timeoutId: NodeJS.Timeout;
  const timeoutPromise = new Promise<never>((_, reject) => {
    timeoutId = setTimeout(() => {
      reject(new Error(errorMessage));
    }, timeoutMs);
  });

  try {
    const result = await Promise.race([promise, timeoutPromise]);
    clearTimeout(timeoutId!);
    return result;
  } catch (error) {
    clearTimeout(timeoutId!);
    throw error;
  }
}

/**
 * Check Redis connectivity
 */
async function checkRedis(): Promise<{
  healthy: boolean;
  responseTimeMs: number;
  error: string | null;
}> {
  const startTime = Date.now();

  if (config.isTest) {
    return {
      healthy: true,
      responseTimeMs: 0,
      error: null,
    };
  }

  try {
    const client = new Redis(config.redisUrl, {
      maxRetriesPerRequest: 1,
      enableOfflineQueue: false,
      lazyConnect: true,
      connectTimeout: HEALTH_CHECK_TIMEOUT,
    });

    await withTimeout(
      client.connect(),
      HEALTH_CHECK_TIMEOUT,
      'Redis connection timeout'
    );

    const pingResult = await withTimeout(
      client.ping(),
      HEALTH_CHECK_TIMEOUT,
      'Redis ping timeout'
    );

    await client.quit();

    return {
      healthy: pingResult === 'PONG',
      responseTimeMs: Date.now() - startTime,
      error: null,
    };
  } catch (error) {
    return {
      healthy: false,
      responseTimeMs: Date.now() - startTime,
      error: error instanceof Error ? error.message : 'Unknown error',
    };
  }
}

/**
 * Check Kubernetes connectivity
 */
async function checkK8s(): Promise<{
  healthy: boolean;
  responseTimeMs: number;
  error: string | null;
}> {
  const startTime = Date.now();

  if (config.isTest) {
    return {
      healthy: true,
      responseTimeMs: 0,
      error: null,
    };
  }

  try {
    const api = getCoreApi();

    // Use listNamespace with limit=1 as a lightweight API connectivity check
    await withTimeout(
      api.listNamespace({ limit: 1 }),
      HEALTH_CHECK_TIMEOUT,
      'Kubernetes API timeout'
    );

    return {
      healthy: true,
      responseTimeMs: Date.now() - startTime,
      error: null,
    };
  } catch (error) {
    return {
      healthy: false,
      responseTimeMs: Date.now() - startTime,
      error: error instanceof Error ? error.message : 'Unknown error',
    };
  }
}

export interface HealthResponse {
  status: 'ok' | 'degraded' | 'unhealthy';
  timestamp: string;
  version: string;
  uptime: {
    seconds: number;
    formatted: string;
  };
}

export interface ReadinessResponse extends HealthResponse {
  checks: {
    database: {
      status: 'ok' | 'unhealthy';
      responseTimeMs: number;
      error: string | null;
    };
    redis: {
      status: 'ok' | 'unhealthy';
      responseTimeMs: number;
      error: string | null;
    };
    kubernetes: {
      status: 'ok' | 'unhealthy';
      responseTimeMs: number;
      error: string | null;
    };
  };
}

export interface LivenessResponse {
  status: 'ok';
  timestamp: string;
}

/**
 * GET /health
 * Basic health check - returns 200 if server is running
 * Includes version and uptime in response
 */
router.get('/', (_req: Request, res: Response): void => {
  const uptimeSeconds = getUptimeSeconds();

  const response: HealthResponse = {
    status: 'ok',
    timestamp: new Date().toISOString(),
    version: getVersion(),
    uptime: {
      seconds: uptimeSeconds,
      formatted: formatUptime(uptimeSeconds),
    },
  };

  res.json(response);
});

/**
 * GET /health/ready
 * Readiness check - returns 200 when all dependencies are connected
 * Checks: Database, Redis, Kubernetes
 * Returns 503 if any dependency is unhealthy
 */
router.get('/ready', (_req: Request, res: Response): void => {
  const uptimeSeconds = getUptimeSeconds();

  void (async (): Promise<void> => {

  try {
    const [dbResult, redisResult, k8sResult] = await Promise.all([
      withTimeout(
        dbHealthCheck(),
        HEALTH_CHECK_TIMEOUT,
        'Database health check timeout'
      ).catch((error) => ({
        healthy: false,
        version: null,
        error: error instanceof Error ? error.message : 'Unknown error',
        responseTimeMs: HEALTH_CHECK_TIMEOUT,
      })),
      checkRedis(),
      checkK8s(),
    ]);

    const allHealthy = dbResult.healthy && redisResult.healthy && k8sResult.healthy;
    const someHealthy = dbResult.healthy || redisResult.healthy || k8sResult.healthy;

    let status: 'ok' | 'degraded' | 'unhealthy';
    let httpStatus: number;

    if (allHealthy) {
      status = 'ok';
      httpStatus = 200;
    } else if (someHealthy) {
      status = 'degraded';
      httpStatus = 503;
    } else {
      status = 'unhealthy';
      httpStatus = 503;
    }

    const response: ReadinessResponse = {
      status,
      timestamp: new Date().toISOString(),
      version: getVersion(),
      uptime: {
        seconds: uptimeSeconds,
        formatted: formatUptime(uptimeSeconds),
      },
      checks: {
        database: {
          status: dbResult.healthy ? 'ok' : 'unhealthy',
          responseTimeMs: dbResult.responseTimeMs,
          error: dbResult.error,
        },
        redis: {
          status: redisResult.healthy ? 'ok' : 'unhealthy',
          responseTimeMs: redisResult.responseTimeMs,
          error: redisResult.error,
        },
        kubernetes: {
          status: k8sResult.healthy ? 'ok' : 'unhealthy',
          responseTimeMs: k8sResult.responseTimeMs,
          error: k8sResult.error,
        },
      },
    };

    if (!allHealthy) {
      logger.warn('Readiness check failed', {
        database: dbResult.healthy ? 'ok' : dbResult.error,
        redis: redisResult.healthy ? 'ok' : redisResult.error,
        kubernetes: k8sResult.healthy ? 'ok' : k8sResult.error,
      });
    }

    res.status(httpStatus).json(response);
  } catch (error) {
    logger.error('Readiness check error', {
      error: error instanceof Error ? error.message : 'Unknown error',
    });

    res.status(503).json({
      status: 'unhealthy',
      timestamp: new Date().toISOString(),
      version: getVersion(),
      uptime: {
        seconds: uptimeSeconds,
        formatted: formatUptime(uptimeSeconds),
      },
      checks: {
        database: { status: 'unhealthy', responseTimeMs: 0, error: 'Check failed' },
        redis: { status: 'unhealthy', responseTimeMs: 0, error: 'Check failed' },
        kubernetes: { status: 'unhealthy', responseTimeMs: 0, error: 'Check failed' },
      },
    });
  }
  })();
});

/**
 * GET /health/live
 * Liveness check - returns 200 if server is responding
 */
router.get('/live', (_req: Request, res: Response): void => {
  const response: LivenessResponse = {
    status: 'ok',
    timestamp: new Date().toISOString(),
  };

  res.json(response);
});

export { router as healthRouter };
