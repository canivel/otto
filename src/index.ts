import { createServer, Server as HttpServer } from 'http';
import express, { Request, Response } from 'express';
import { authMiddleware } from './middleware/auth.js';
import { requestLogger } from './middleware/requestLogger.js';
import { errorHandler, notFoundHandler } from './middleware/errorHandler.js';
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
import { initWebSocketServer, closeWebSocketServer } from './websocket/index.js';
import { logger } from './utils/logger.js';

const app = express();
const PORT = process.env['PORT'] ?? 3000;

// Create HTTP server for both Express and WebSocket
const httpServer: HttpServer = createServer(app);

app.use(express.json());

// Request logging middleware (adds request ID)
app.use(requestLogger);

// Clerk authentication middleware
app.use(authMiddleware);

app.get('/health', (_req: Request, res: Response) => {
  res.json({ status: 'ok', timestamp: new Date().toISOString() });
});

app.get('/', (_req: Request, res: Response) => {
  res.json({ message: 'Otto Cloud API' });
});

// Auth routes
app.use('/api/auth', authRouter);

// Organization routes
app.use('/api/orgs', organizationsRouter);

// Project routes
app.use('/api/projects', projectsRouter);

// PRD routes (nested under projects)
app.use('/api/projects/:projectId/prd', prdsRouter);

// Story routes (nested under projects)
app.use('/api/projects/:projectId/stories', storiesRouter);

// GitHub routes
app.use('/api/github', githubRouter);

// Run routes (nested under projects)
app.use('/api/projects/:projectId/runs', runsRouter);

// Stripe billing routes
app.use('/api/stripe', stripeRouter);

// Usage routes (nested under orgs)
app.use('/api/orgs', usageRouter);

// Billing routes (nested under orgs)
app.use('/api/orgs', billingRouter);

// Webhook routes (nested under projects)
app.use('/api/projects/:projectId/webhooks', webhooksRouter);

// API keys routes
app.use('/api/api-keys', apiKeysRouter);

// Device authentication routes (for CLI)
app.use('/api/auth/device', deviceRouter);

// 404 handler for unmatched routes (must be after all routes)
app.use(notFoundHandler);

// Global error handler (must be last middleware)
app.use(errorHandler);

export function startServer(): HttpServer {
  // Initialize WebSocket server attached to HTTP server
  initWebSocketServer(httpServer);

  httpServer.listen(PORT, () => {
    logger.info(`Server running on port ${PORT}`);
    logger.info(`WebSocket server available at ws://localhost:${PORT}/ws`);
  });

  return httpServer;
}

export function stopServer(): void {
  closeWebSocketServer();
  httpServer.close();
}

export { app, httpServer };

// Start server if running directly
if (import.meta.url === `file://${process.argv[1]}`) {
  startServer();
}
