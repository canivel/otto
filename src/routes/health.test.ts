import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import request from 'supertest';
import express from 'express';
import { healthRouter, type HealthResponse, type ReadinessResponse, type LivenessResponse } from './health.js';

vi.mock('../db/index.js', () => ({
  healthCheck: vi.fn(),
}));

vi.mock('../services/k8sService.js', () => ({
  getCoreApi: vi.fn(),
}));

vi.mock('../config/index.js', () => ({
  config: {
    isTest: true,
    redisUrl: 'redis://localhost:6379',
  },
}));

vi.mock('../utils/logger.js', () => ({
  logger: {
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
    debug: vi.fn(),
  },
}));

const { healthCheck: mockDbHealthCheck } = await import('../db/index.js');

const createTestApp = (): express.Application => {
  const app = express();
  app.use('/health', healthRouter);
  return app;
};

describe('Health Routes', () => {
  let app: express.Application;

  beforeEach(() => {
    app = createTestApp();
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  describe('GET /health', () => {
    it('should return 200 with ok status', async () => {
      const response = await request(app).get('/health');
      const body = response.body as HealthResponse;

      expect(response.status).toBe(200);
      expect(body).toHaveProperty('status', 'ok');
      expect(body).toHaveProperty('timestamp');
      expect(body).toHaveProperty('version');
      expect(body).toHaveProperty('uptime');
      expect(body.uptime).toHaveProperty('seconds');
      expect(body.uptime).toHaveProperty('formatted');
    });

    it('should include version information', async () => {
      const response = await request(app).get('/health');
      const body = response.body as HealthResponse;

      expect(response.status).toBe(200);
      expect(typeof body.version).toBe('string');
    });

    it('should include uptime as a number', async () => {
      const response = await request(app).get('/health');
      const body = response.body as HealthResponse;

      expect(response.status).toBe(200);
      expect(typeof body.uptime.seconds).toBe('number');
      expect(body.uptime.seconds).toBeGreaterThanOrEqual(0);
    });
  });

  describe('GET /health/live', () => {
    it('should return 200 with ok status for liveness check', async () => {
      const response = await request(app).get('/health/live');
      const body = response.body as LivenessResponse;

      expect(response.status).toBe(200);
      expect(body).toHaveProperty('status', 'ok');
      expect(body).toHaveProperty('timestamp');
    });

    it('should always succeed as long as server is responding', async () => {
      const response = await request(app).get('/health/live');
      const body = response.body as LivenessResponse;

      expect(response.status).toBe(200);
      expect(body.status).toBe('ok');
    });
  });

  describe('GET /health/ready', () => {
    it('should return 200 when all dependencies are healthy', async () => {
      vi.mocked(mockDbHealthCheck).mockResolvedValue({
        healthy: true,
        version: 'PostgreSQL 15.1',
        error: null,
        responseTimeMs: 5,
      });

      const response = await request(app).get('/health/ready');
      const body = response.body as ReadinessResponse;

      expect(response.status).toBe(200);
      expect(body).toHaveProperty('status', 'ok');
      expect(body).toHaveProperty('checks');
      expect(body.checks).toHaveProperty('database');
      expect(body.checks).toHaveProperty('redis');
      expect(body.checks).toHaveProperty('kubernetes');
    });

    it('should return 503 when database is unhealthy', async () => {
      vi.mocked(mockDbHealthCheck).mockResolvedValue({
        healthy: false,
        version: null,
        error: 'Connection refused',
        responseTimeMs: 5000,
      });

      const response = await request(app).get('/health/ready');
      const body = response.body as ReadinessResponse;

      expect(response.status).toBe(503);
      expect(body.status).toMatch(/unhealthy|degraded/);
      expect(body.checks.database.status).toBe('unhealthy');
      expect(body.checks.database.error).toBe('Connection refused');
    });

    it('should include version and uptime in readiness response', async () => {
      vi.mocked(mockDbHealthCheck).mockResolvedValue({
        healthy: true,
        version: 'PostgreSQL 15.1',
        error: null,
        responseTimeMs: 5,
      });

      const response = await request(app).get('/health/ready');
      const body = response.body as ReadinessResponse;

      expect(body).toHaveProperty('version');
      expect(body).toHaveProperty('uptime');
      expect(body.uptime).toHaveProperty('seconds');
      expect(body.uptime).toHaveProperty('formatted');
    });

    it('should include response times for each check', async () => {
      vi.mocked(mockDbHealthCheck).mockResolvedValue({
        healthy: true,
        version: 'PostgreSQL 15.1',
        error: null,
        responseTimeMs: 10,
      });

      const response = await request(app).get('/health/ready');
      const body = response.body as ReadinessResponse;

      expect(body.checks.database).toHaveProperty('responseTimeMs');
      expect(body.checks.redis).toHaveProperty('responseTimeMs');
      expect(body.checks.kubernetes).toHaveProperty('responseTimeMs');
    });

    it('should return degraded status when some checks fail', async () => {
      vi.mocked(mockDbHealthCheck).mockResolvedValue({
        healthy: false,
        version: null,
        error: 'Database timeout',
        responseTimeMs: 5000,
      });

      const response = await request(app).get('/health/ready');
      const body = response.body as ReadinessResponse;

      expect(response.status).toBe(503);
      expect(['degraded', 'unhealthy']).toContain(body.status);
    });

    it('should handle database health check timeout', async () => {
      vi.mocked(mockDbHealthCheck).mockRejectedValue(new Error('Database health check timeout'));

      const response = await request(app).get('/health/ready');
      const body = response.body as ReadinessResponse;

      expect(response.status).toBe(503);
      expect(body.checks.database.status).toBe('unhealthy');
    });
  });
});

describe('Health Response Types', () => {
  let app: express.Application;

  beforeEach(() => {
    app = createTestApp();
    vi.clearAllMocks();
  });

  it('/health should return HealthResponse format', async () => {
    const response = await request(app).get('/health');
    const body = response.body as HealthResponse;

    expect(body.status).toBe('ok');
    expect(typeof body.timestamp).toBe('string');
    expect(typeof body.version).toBe('string');
    expect(typeof body.uptime.seconds).toBe('number');
    expect(typeof body.uptime.formatted).toBe('string');
  });

  it('/health/live should return LivenessResponse format', async () => {
    const response = await request(app).get('/health/live');
    const body = response.body as LivenessResponse;

    expect(body.status).toBe('ok');
    expect(typeof body.timestamp).toBe('string');
  });

  it('/health/ready should return ReadinessResponse format', async () => {
    vi.mocked(mockDbHealthCheck).mockResolvedValue({
      healthy: true,
      version: 'PostgreSQL 15.1',
      error: null,
      responseTimeMs: 5,
    });

    const response = await request(app).get('/health/ready');
    const body = response.body as ReadinessResponse;

    expect(typeof body.status).toBe('string');
    expect(typeof body.timestamp).toBe('string');
    expect(typeof body.version).toBe('string');
    expect(typeof body.uptime.seconds).toBe('number');
    expect(typeof body.uptime.formatted).toBe('string');
    expect(typeof body.checks.database.status).toBe('string');
    expect(typeof body.checks.database.responseTimeMs).toBe('number');
    expect(typeof body.checks.redis.status).toBe('string');
    expect(typeof body.checks.redis.responseTimeMs).toBe('number');
    expect(typeof body.checks.kubernetes.status).toBe('string');
    expect(typeof body.checks.kubernetes.responseTimeMs).toBe('number');
  });
});
