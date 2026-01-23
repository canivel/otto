/**
 * Rate limiter middleware tests
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import express, { Request, Response, NextFunction } from 'express';
import rateLimit from 'express-rate-limit';

// Mock the config to ensure test mode
vi.mock('../config/index.js', () => ({
  config: {
    isTest: true,
    redisUrl: 'redis://localhost:6379',
  },
}));

// Mock the logger
vi.mock('../utils/logger.js', () => ({
  logger: {
    warn: vi.fn(),
    info: vi.fn(),
    error: vi.fn(),
  },
}));

interface TestResponse {
  status: string;
  error?: string;
  message?: string;
  retryAfter?: number;
}

describe('rateLimiter', () => {
  describe('rate limit behavior', () => {
    let app: express.Express;

    beforeEach(() => {
      app = express();
      app.use(express.json());

      // Create a simple test rate limiter with 3 requests per window
      const testLimiter = rateLimit({
        windowMs: 60 * 1000,
        limit: 3,
        standardHeaders: true,
        legacyHeaders: true,
        handler: (_req: Request, res: Response): void => {
          res.status(429).json({
            error: 'TooManyRequests',
            message: 'Rate limit exceeded',
            retryAfter: 60,
          });
        },
      });

      app.use('/test', testLimiter, (_req: Request, res: Response) => {
        res.json({ status: 'ok' });
      });
    });

    it('should allow requests within the limit', async () => {
      const response1 = await request(app).get('/test');
      expect(response1.status).toBe(200);
      expect((response1.body as TestResponse).status).toBe('ok');

      const response2 = await request(app).get('/test');
      expect(response2.status).toBe(200);
      expect((response2.body as TestResponse).status).toBe('ok');

      const response3 = await request(app).get('/test');
      expect(response3.status).toBe(200);
      expect((response3.body as TestResponse).status).toBe('ok');
    });

    it('should block requests exceeding the limit with 429', async () => {
      // Use up the limit
      await request(app).get('/test');
      await request(app).get('/test');
      await request(app).get('/test');

      // This should be blocked
      const response = await request(app).get('/test');
      expect(response.status).toBe(429);
      expect((response.body as TestResponse).error).toBe('TooManyRequests');
      expect((response.body as TestResponse).message).toBe('Rate limit exceeded');
      expect((response.body as TestResponse).retryAfter).toBe(60);
    });

    it('should include rate limit headers in response', async () => {
      const response = await request(app).get('/test');
      expect(response.status).toBe(200);

      // Check for legacy headers (more widely supported in tests)
      expect(response.headers['x-ratelimit-limit']).toBe('3');
      expect(response.headers['x-ratelimit-remaining']).toBe('2');
    });
  });

  describe('exported limiters configuration', () => {
    it('should export authRateLimiter', async () => {
      const { authRateLimiter } = await import('./rateLimiter.js');
      expect(authRateLimiter).toBeDefined();
      expect(typeof authRateLimiter).toBe('function');
    });

    it('should export apiRateLimiter', async () => {
      const { apiRateLimiter } = await import('./rateLimiter.js');
      expect(apiRateLimiter).toBeDefined();
      expect(typeof apiRateLimiter).toBe('function');
    });

    it('should export runCreationRateLimiter', async () => {
      const { runCreationRateLimiter } = await import('./rateLimiter.js');
      expect(runCreationRateLimiter).toBeDefined();
      expect(typeof runCreationRateLimiter).toBe('function');
    });

    it('should export deviceCodeRateLimiter', async () => {
      const { deviceCodeRateLimiter } = await import('./rateLimiter.js');
      expect(deviceCodeRateLimiter).toBeDefined();
      expect(typeof deviceCodeRateLimiter).toBe('function');
    });

    it('should export closeRateLimiterRedis', async () => {
      const { closeRateLimiterRedis } = await import('./rateLimiter.js');
      expect(closeRateLimiterRedis).toBeDefined();
      expect(typeof closeRateLimiterRedis).toBe('function');
    });
  });

  describe('organization-based rate limiting', () => {
    let app: express.Express;

    beforeEach(() => {
      // Reset modules to get fresh limiters
      vi.resetModules();

      app = express();
      app.use(express.json());

      // Store org id in a custom header-based property for testing
      // This avoids conflicts with the global Express.Request type extension
      type TestRequest = Request & { _testOrgId?: string };

      // Middleware to set org context (simplified for testing)
      app.use((req: Request, _res: Response, next: NextFunction) => {
        const orgId = req.headers['x-org-id'];
        if (orgId) {
          (req as TestRequest)._testOrgId = orgId as string;
        }
        next();
      });

      // Create a test limiter with org-based key generation
      // Uses org ID if available, otherwise falls back to a constant key for testing
      const testLimiter = rateLimit({
        windowMs: 60 * 1000,
        limit: 2,
        standardHeaders: true,
        legacyHeaders: true,
        keyGenerator: (req: Request): string => {
          const testReq = req as TestRequest;
          if (testReq._testOrgId) {
            return `test:org:${testReq._testOrgId}`;
          }
          return 'test:default';
        },
        handler: (_req: Request, res: Response): void => {
          res.status(429).json({
            error: 'TooManyRequests',
            message: 'Rate limit exceeded',
          });
        },
      });

      app.use('/test', testLimiter, (_req: Request, res: Response) => {
        res.json({ status: 'ok' });
      });
    });

    it('should apply separate limits per organization', async () => {
      // Org A: 2 requests (at limit)
      await request(app).get('/test').set('x-org-id', 'org-a');
      await request(app).get('/test').set('x-org-id', 'org-a');

      // Org A: blocked
      const responseA = await request(app)
        .get('/test')
        .set('x-org-id', 'org-a');
      expect(responseA.status).toBe(429);

      // Org B: should still work (separate limit)
      const responseB = await request(app)
        .get('/test')
        .set('x-org-id', 'org-b');
      expect(responseB.status).toBe(200);
    });
  });

  describe('health check bypass', () => {
    let app: express.Express;

    beforeEach(() => {
      app = express();
      app.use(express.json());

      // Create a test limiter with health check skip
      const testLimiter = rateLimit({
        windowMs: 60 * 1000,
        limit: 1,
        standardHeaders: true,
        legacyHeaders: true,
        skip: (req: Request): boolean => {
          return req.path === '/health';
        },
        handler: (_req: Request, res: Response): void => {
          res.status(429).json({
            error: 'TooManyRequests',
            message: 'Rate limit exceeded',
          });
        },
      });

      app.use(testLimiter);

      app.get('/health', (_req: Request, res: Response) => {
        res.json({ status: 'healthy' });
      });

      app.get('/api/test', (_req: Request, res: Response) => {
        res.json({ status: 'ok' });
      });
    });

    it('should skip rate limiting for health check endpoint', async () => {
      // Use up the limit on /api/test
      await request(app).get('/api/test');

      // /api/test should be blocked
      const blockedResponse = await request(app).get('/api/test');
      expect(blockedResponse.status).toBe(429);

      // /health should still work (bypassed)
      const healthResponse = await request(app).get('/health');
      expect(healthResponse.status).toBe(200);
      expect((healthResponse.body as TestResponse).status).toBe('healthy');
    });
  });
});
