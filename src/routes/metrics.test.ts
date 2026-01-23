import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import express from 'express';
import { metricsRouter } from './metrics.js';

vi.mock('../services/metricsService.js', () => ({
  getMetrics: vi.fn(),
  getMetricsContentType: vi.fn(),
}));

vi.mock('../utils/logger.js', () => ({
  logger: {
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
    debug: vi.fn(),
  },
}));

const { getMetrics, getMetricsContentType } = await import('../services/metricsService.js');

function createTestApp(): express.Application {
  const app = express();
  app.use('/metrics', metricsRouter);
  return app;
}

describe('Metrics Routes', () => {
  let app: express.Application;

  beforeEach(() => {
    app = createTestApp();
    vi.clearAllMocks();
  });

  describe('GET /metrics', () => {
    it('should return Prometheus metrics', async () => {
      const mockMetrics = `# HELP http_requests_total Total HTTP requests
# TYPE http_requests_total counter
http_requests_total{method="GET",route="/health"} 42`;

      vi.mocked(getMetrics).mockResolvedValue(mockMetrics);
      vi.mocked(getMetricsContentType).mockReturnValue('text/plain; version=0.0.4; charset=utf-8');

      const response = await request(app).get('/metrics');

      expect(response.status).toBe(200);
      expect(response.text).toBe(mockMetrics);
      expect(response.headers['content-type']).toContain('text/plain');
    });

    it('should set correct content type for Prometheus', async () => {
      const contentType = 'text/plain; version=0.0.4; charset=utf-8';
      vi.mocked(getMetrics).mockResolvedValue('');
      vi.mocked(getMetricsContentType).mockReturnValue(contentType);

      const response = await request(app).get('/metrics');

      expect(response.status).toBe(200);
      expect(response.headers['content-type']).toContain('text/plain');
    });

    it('should return 500 if metrics collection fails', async () => {
      vi.mocked(getMetrics).mockRejectedValue(new Error('Metrics collection failed'));
      vi.mocked(getMetricsContentType).mockReturnValue('text/plain');

      const response = await request(app).get('/metrics');

      expect(response.status).toBe(500);
      expect(response.body).toHaveProperty('error', 'MetricsError');
    });
  });
});

describe('Metrics Content', () => {
  let app: express.Application;

  beforeEach(() => {
    app = createTestApp();
    vi.clearAllMocks();
  });

  it('should include HTTP request metrics', async () => {
    const mockMetrics = `# HELP http_requests_total Total number of HTTP requests
# TYPE http_requests_total counter
http_requests_total{method="GET",route="/health",status_code="200"} 10
http_requests_total{method="POST",route="/api/projects",status_code="201"} 5`;

    vi.mocked(getMetrics).mockResolvedValue(mockMetrics);
    vi.mocked(getMetricsContentType).mockReturnValue('text/plain');

    const response = await request(app).get('/metrics');

    expect(response.text).toContain('http_requests_total');
    expect(response.text).toContain('method="GET"');
    expect(response.text).toContain('status_code="200"');
  });

  it('should include request duration histogram', async () => {
    const mockMetrics = `# HELP http_request_duration_seconds Duration of HTTP requests in seconds
# TYPE http_request_duration_seconds histogram
http_request_duration_seconds_bucket{method="GET",route="/health",le="0.1"} 50`;

    vi.mocked(getMetrics).mockResolvedValue(mockMetrics);
    vi.mocked(getMetricsContentType).mockReturnValue('text/plain');

    const response = await request(app).get('/metrics');

    expect(response.text).toContain('http_request_duration_seconds');
  });

  it('should include error metrics', async () => {
    const mockMetrics = `# HELP http_request_errors_total Total number of HTTP request errors
# TYPE http_request_errors_total counter
http_request_errors_total{method="GET",route="/api/projects",error_type="server_error"} 2`;

    vi.mocked(getMetrics).mockResolvedValue(mockMetrics);
    vi.mocked(getMetricsContentType).mockReturnValue('text/plain');

    const response = await request(app).get('/metrics');

    expect(response.text).toContain('http_request_errors_total');
    expect(response.text).toContain('error_type="server_error"');
  });
});
