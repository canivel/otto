/**
 * Rate limiting middleware
 * Protects API endpoints from abuse with configurable limits
 * Uses Redis for distributed rate limiting across multiple instances
 */

import rateLimit, { type Options, type RateLimitRequestHandler } from 'express-rate-limit';
import RedisStore from 'rate-limit-redis';
import { Redis } from 'ioredis';
import { Request, Response } from 'express';
import { config } from '../config/index.js';
import { logger } from '../utils/logger.js';

/**
 * Get key identifier for rate limiting
 * Uses org ID for authenticated requests (separate limits per org)
 * Falls back to IP for unauthenticated requests
 */
function getKeyGenerator(prefix: string): (req: Request) => string {
  return (req: Request): string => {
    // Try to get org ID from request (set by orgContext middleware)
    const orgReq = req as Request & { org?: { id: string } };
    if (orgReq.org?.id) {
      return `${prefix}:org:${orgReq.org.id}`;
    }

    // Fall back to IP address for unauthenticated requests
    const forwarded = req.headers['x-forwarded-for'];
    const ip =
      typeof forwarded === 'string'
        ? forwarded.split(',')[0]?.trim()
        : req.socket.remoteAddress;
    return `${prefix}:ip:${ip ?? 'unknown'}`;
  };
}

/**
 * Create a Redis client for rate limiting
 * Returns null if Redis is not available (falls back to in-memory)
 */
async function createRedisClient(): Promise<Redis | null> {
  if (config.isTest) {
    return null;
  }

  try {
    const client = new Redis(config.redisUrl, {
      maxRetriesPerRequest: null, // Don't throw on request failures (required for graceful fallback)
      enableOfflineQueue: false, // Don't queue commands when disconnected
      lazyConnect: true,
      connectTimeout: 3000,
      retryStrategy: (times: number) => {
        if (times > 2) {
          logger.warn('Rate limiter Redis connection failed, using in-memory store');
          return null; // Stop retrying
        }
        return Math.min(times * 100, 500);
      },
    });

    client.on('error', (err: Error) => {
      logger.warn('Rate limiter Redis connection error:', { error: err.message });
    });

    // Try to connect with timeout
    try {
      await Promise.race([
        client.connect(),
        new Promise((_, reject) => setTimeout(() => reject(new Error('Connection timeout')), 3000))
      ]);

      // Test the connection
      await client.ping();
      logger.info('Rate limiter connected to Redis');
      return client;
    } catch (connectErr) {
      logger.warn('Rate limiter Redis connect failed, using in-memory store:', {
        error: connectErr instanceof Error ? connectErr.message : 'Unknown error'
      });
      client.disconnect();
      return null;
    }
  } catch (err) {
    logger.warn('Failed to create Redis client for rate limiting, using in-memory store', {
      error: err instanceof Error ? err.message : 'Unknown error',
    });
    return null;
  }
}

// Shared Redis client for rate limiting
let redisClient: Redis | null = null;
let redisInitialized = false;

/**
 * Initialize Redis client (call once at startup)
 */
export async function initRateLimiterRedis(): Promise<void> {
  if (redisInitialized || config.isTest) {
    return;
  }
  redisInitialized = true;
  redisClient = await createRedisClient();
}

/**
 * Get Redis client (returns null if not connected)
 */
function getRedisClient(): Redis | null {
  return redisClient;
}

/**
 * Create rate limiter with optional Redis store
 */
function createRateLimiter(options: {
  windowMs: number;
  limit: number;
  prefix: string;
  message: string;
}): RateLimitRequestHandler {
  const { windowMs, limit, prefix, message } = options;

  const baseConfig: Partial<Options> = {
    windowMs,
    limit,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    keyGenerator: getKeyGenerator(prefix),
    handler: (req: Request, res: Response): void => {
      const retryAfter = res.getHeader('Retry-After');
      logger.warn('Rate limit exceeded', {
        path: req.path,
        method: req.method,
        prefix,
        retryAfter,
      });
      res.status(429).json({
        error: 'TooManyRequests',
        message,
        retryAfter: typeof retryAfter === 'number' ? retryAfter : parseInt(String(retryAfter)) || 60,
      });
    },
    skip: (req: Request): boolean => {
      // Skip rate limiting for health checks
      return req.path === '/health';
    },
  };

  const client = getRedisClient();
  if (client) {
    baseConfig.store = new RedisStore({
      sendCommand: (command: string, ...args: string[]): Promise<number> =>
        client.call(command, ...args) as Promise<number>,
      prefix: `rl:${prefix}:`,
    });
  }

  return rateLimit(baseConfig);
}

/**
 * Auth endpoints rate limiter
 * 10 requests per minute (stricter for auth to prevent brute force)
 */
export const authRateLimiter = createRateLimiter({
  windowMs: 60 * 1000, // 1 minute
  limit: 10,
  prefix: 'auth',
  message: 'Too many authentication requests. Please wait before trying again.',
});

/**
 * Run creation rate limiter
 * 30 requests per minute in dev, 10 in production (runs are expensive, limit creation)
 */
export const runCreationRateLimiter = createRateLimiter({
  windowMs: 60 * 1000, // 1 minute
  limit: config.isDevelopment ? 30 : 10,
  prefix: 'runs',
  message: 'Too many run creation requests. Please wait before starting more runs.',
});

/**
 * General API rate limiter
 * 500 requests per minute in dev, 100 in production (for normal API usage)
 */
export const apiRateLimiter = createRateLimiter({
  windowMs: 60 * 1000, // 1 minute
  limit: config.isDevelopment ? 500 : 100,
  prefix: 'api',
  message: 'Too many API requests. Please slow down.',
});

/**
 * Device code rate limiter
 * Uses auth limiter (10/minute) since it's part of auth flow
 */
export const deviceCodeRateLimiter = authRateLimiter;

/**
 * Close Redis connection for graceful shutdown
 */
export function closeRateLimiterRedis(): void {
  if (redisClient) {
    redisClient.disconnect();
    redisClient = null;
  }
}
