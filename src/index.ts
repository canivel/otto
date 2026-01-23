import { createServer, Server as HttpServer } from 'http';
import { fileURLToPath } from 'url';
import { resolve } from 'path';
import express, { Request, Response } from 'express';
import { authMiddleware } from './middleware/auth.js';
import { requestLogger } from './middleware/requestLogger.js';
import { errorHandler, notFoundHandler } from './middleware/errorHandler.js';
import { metricsMiddleware } from './middleware/metricsMiddleware.js';
import {
  authRateLimiter,
  apiRateLimiter,
  closeRateLimiterRedis,
  initRateLimiterRedis,
} from './middleware/rateLimiter.js';
import { authRouter } from './routes/auth.js';
import { organizationsRouter } from './routes/organizations.js';
import { projectsRouter } from './routes/projects.js';
import { prdsRouter } from './routes/prds.js';
import { storiesRouter } from './routes/stories.js';
import { githubRouter } from './routes/github.js';
import { runsRouter } from './routes/runs.js';
import { stripeRouter } from './routes/stripe.js';
import { usageRouter } from './routes/usage.js';
import { billingRouter } from './routes/billing.js';
import { webhooksRouter } from './routes/webhooks.js';
import { apiKeysRouter } from './routes/apiKeys.js';
import { deviceRouter } from './routes/device.js';
import { healthRouter } from './routes/health.js';
import { metricsRouter } from './routes/metrics.js';
import { filesRouter } from './routes/files.js';
import { auditLogRouter } from './routes/auditLog.js';
import { docsRouter } from './routes/docs.js';
import { artifactsRouter } from './routes/artifacts.js';
import { initWebSocketServer, closeWebSocketServer } from './websocket/index.js';
import { logger } from './utils/logger.js';

const app = express();
const PORT = process.env['PORT'] ?? 3000;

// Create HTTP server for both Express and WebSocket
const httpServer: HttpServer = createServer(app);

app.use(express.json());

// Metrics middleware (tracks request count, latency, error rate)
app.use(metricsMiddleware);

// Request logging middleware (adds request ID)
app.use(requestLogger);

// Clerk authentication middleware
app.use(authMiddleware);

// Health check routes (no auth required)
app.use('/health', healthRouter);

// Metrics endpoint for Prometheus scraping (no auth required)
app.use('/metrics', metricsRouter);

// API documentation (Swagger UI) - no auth required
app.use('/api/docs', docsRouter);

app.get('/', (_req: Request, res: Response) => {
  res.json({ message: 'Otto Agent API' });
});

// Auth routes (stricter rate limit: 10/minute)
app.use('/api/auth', authRateLimiter, authRouter);

// Device authentication routes (for CLI) - auth rate limit
app.use('/api/auth/device', authRateLimiter, deviceRouter);

// API routes (general rate limit: 100/minute)
// Organization routes
app.use('/api/orgs', apiRateLimiter, organizationsRouter);

// Project routes
app.use('/api/projects', apiRateLimiter, projectsRouter);

// PRD routes (nested under projects)
app.use('/api/projects/:projectId/prd', apiRateLimiter, prdsRouter);

// Story routes (nested under projects)
app.use('/api/projects/:projectId/stories', apiRateLimiter, storiesRouter);

// GitHub routes
app.use('/api/github', apiRateLimiter, githubRouter);

// Run routes - POST uses stricter limit, GET uses general limit
// Run creation has specific rate limiter applied in the router
app.use('/api/projects/:projectId/runs', apiRateLimiter, runsRouter);

// Stripe billing routes
app.use('/api/stripe', apiRateLimiter, stripeRouter);

// Usage routes (nested under orgs)
app.use('/api/orgs', apiRateLimiter, usageRouter);

// Billing routes (nested under orgs)
app.use('/api/orgs', apiRateLimiter, billingRouter);

// Audit log routes (nested under orgs)
app.use('/api/orgs', apiRateLimiter, auditLogRouter);

// Webhook routes (nested under projects)
app.use('/api/projects/:projectId/webhooks', apiRateLimiter, webhooksRouter);

// File browser routes (nested under projects)
app.use('/api/projects/:projectId/files', apiRateLimiter, filesRouter);

// Artifacts routes (nested under projects)
app.use('/api/projects/:projectId/artifacts', apiRateLimiter, artifactsRouter);

// API keys routes
app.use('/api/api-keys', apiRateLimiter, apiKeysRouter);

// 404 handler for unmatched routes (must be after all routes)
app.use(notFoundHandler);

// Global error handler (must be last middleware)
app.use(errorHandler);

export async function startServer(): Promise<HttpServer> {
  // Initialize Redis for rate limiting (non-blocking, falls back to in-memory if unavailable)
  await initRateLimiterRedis();

  // Initialize WebSocket server attached to HTTP server
  initWebSocketServer(httpServer);

  httpServer.listen(PORT, () => {
    logger.info(`Server running on port ${PORT}`);
    logger.info(`WebSocket server available at ws://localhost:${PORT}/ws`);
    logger.info(`API documentation available at http://localhost:${PORT}/api/docs`);
  });

  return httpServer;
}

export function stopServer(): void {
  closeWebSocketServer();
  closeRateLimiterRedis();
  httpServer.close();
}

export { app, httpServer };

// Start server if running directly
// Handle both Unix and Windows path formats
const isMainModule = process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1]);
if (isMainModule) {
  void startServer();
}
