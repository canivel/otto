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
import { agentsRouter } from './routes/agents.js';
import { agentContextRouter } from './routes/agentContext.js';
import { projectAgentsRouter } from './routes/projectAgents.js';
import {
  evaluationsRouter,
  projectEvaluationsRouter,
  runEvaluationsRouter,
} from './routes/evaluations.js';
import { systemHealthRouter, runHealthRouter } from './routes/systemHealth.js';
import orchestrationRouter from './routes/orchestration.js';
import { claudeAuthRouter } from './routes/claudeAuth.js';
import deploymentProvidersRouter from './routes/deploymentProviders.js';
import projectDeploymentsRouter from './routes/projectDeployments.js';
import { featureRequestsRouter } from './routes/featureRequests.js';
import { githubIssueSyncRouter, githubWebhookRouter } from './routes/githubIssueSync.js';
import { skillsRouter, skillsStandaloneRouter } from './routes/skills.js';
import { projectSecretsRouter } from './routes/projectSecrets.js';
import { pmQuestionsRouter } from './routes/pmQuestions.js';
import { bugReportsRouter } from './routes/bugReports.js';
import { initWebSocketServer, closeWebSocketServer } from './websocket/index.js';
import { createRunWorker, stopRunWorker } from './workers/index.js';
import { createEvaluationWorker, stopEvaluationWorker } from './workers/evaluationWorker.js';
import { createFeatureRequestWorker, stopFeatureRequestWorker } from './workers/featureRequestWorker.js';
import { createPmMonitorWorker, stopPmMonitorWorker, startPmMonitorScheduler } from './workers/pmAgentMonitorWorker.js';
import { runHealthCheck } from './services/healthMonitorService.js';
import { startOrchestrator, stopOrchestrator } from './services/orchestratorService.js';
import { logger } from './utils/logger.js';

// Health check scheduler interval (null when not running)
let healthCheckInterval: NodeJS.Timeout | null = null;

// Health check interval in milliseconds (60 seconds)
const HEALTH_CHECK_INTERVAL_MS = 60 * 1000;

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

// Agent pool routes (org-level)
app.use('/api/orgs/:orgId/agents', apiRateLimiter, agentsRouter);

// Agent context routes (org-level)
app.use('/api/orgs/:orgId/context', apiRateLimiter, agentContextRouter);

// Project agent assignment routes
app.use('/api/projects/:projectId/agents', apiRateLimiter, projectAgentsRouter);

// Evaluation routes
app.use('/api/projects/:projectId', apiRateLimiter, projectEvaluationsRouter);
app.use('/api/runs/:runId', apiRateLimiter, runEvaluationsRouter);
app.use('/api/evaluations', apiRateLimiter, evaluationsRouter);

// System health monitoring routes (admin only)
app.use('/api/health/system', apiRateLimiter, systemHealthRouter);

// Run health endpoints (heartbeat, activity)
app.use('/api/projects/:projectId/runs/:runId', apiRateLimiter, runHealthRouter);

// Orchestration routes (autonomous agent management)
app.use('/api/orchestration', apiRateLimiter, orchestrationRouter);

// Claude authentication routes (for SaaS users to authenticate Claude CLI)
app.use('/api/claude-auth', apiRateLimiter, claudeAuthRouter);

// Deployment provider routes (organization-level)
app.use('/api/deployment-providers', apiRateLimiter, deploymentProvidersRouter);

// Project deployment routes (project-level)
app.use('/api/projects', apiRateLimiter, projectDeploymentsRouter);

// Feature request routes (project-level)
app.use('/api/projects/:projectId/feature-requests', apiRateLimiter, featureRequestsRouter);

// GitHub issue sync routes (project-level)
app.use('/api/projects/:projectId/github-issues', apiRateLimiter, githubIssueSyncRouter);

// Skills routes (project-level and standalone)
app.use('/api/projects/:projectId/skills', apiRateLimiter, skillsRouter);
app.use('/api/skills', apiRateLimiter, skillsStandaloneRouter);

// Project secrets routes (encrypted env vars)
app.use('/api/projects/:projectId/secrets', apiRateLimiter, projectSecretsRouter);

// PM Questions routes (PM agent questions to users)
app.use('/api/projects/:projectId/questions', apiRateLimiter, pmQuestionsRouter);

// Bug reports routes (user-submitted bugs triaged by PM)
app.use('/api/projects/:projectId/bugs', apiRateLimiter, bugReportsRouter);

// GitHub webhooks (no auth - uses signature verification)
app.use('/api/github/webhooks', githubWebhookRouter);

// 404 handler for unmatched routes (must be after all routes)
app.use(notFoundHandler);

// Global error handler (must be last middleware)
app.use(errorHandler);

export async function startServer(): Promise<HttpServer> {
  // Initialize Redis for rate limiting (non-blocking, falls back to in-memory if unavailable)
  await initRateLimiterRedis();

  // Initialize WebSocket server attached to HTTP server
  initWebSocketServer(httpServer);

  // Start the run worker to process queued jobs
  createRunWorker();
  logger.info('Run worker started');

  // Start the evaluation worker to process PM evaluations
  createEvaluationWorker();
  logger.info('Evaluation worker started');

  // Start the feature request worker to process feature requests into stories
  createFeatureRequestWorker();
  logger.info('Feature request worker started');

  // Start the PM Agent monitor worker and scheduler
  createPmMonitorWorker();
  startPmMonitorScheduler(60000); // Check every minute
  logger.info('PM Agent monitor worker started (interval: 60s)');

  // Start the health check scheduler (runs every 60 seconds)
  healthCheckInterval = setInterval(() => {
    void (async () => {
      try {
        const result = await runHealthCheck();
        if (result.stuckRunsDetected > 0) {
          logger.info('Health check completed', {
            stuckRunsDetected: result.stuckRunsDetected,
            recoveriesAttempted: result.recoveriesAttempted,
            recoveriesSucceeded: result.recoveriesSucceeded,
          });
        }
      } catch (error) {
        logger.error('Health check failed', {
          error: error instanceof Error ? error.message : 'Unknown error',
        });
      }
    })();
  }, HEALTH_CHECK_INTERVAL_MS);
  logger.info('Health check scheduler started (interval: 60s)');

  // Start the orchestrator for autonomous agent management
  // This enables 24/7 continuous work picking without manual intervention
  try {
    await startOrchestrator({
      pollIntervalMs: 5000, // Check for work every 5 seconds
      maxConcurrentProjects: 10, // Process up to 10 projects at once
      autoStart: true,
    });
    logger.info('Orchestrator started (autonomous mode enabled)');
  } catch (error) {
    logger.error('Failed to start orchestrator', {
      error: error instanceof Error ? error.message : 'Unknown error',
    });
  }

  httpServer.listen(PORT, () => {
    logger.info(`Server running on port ${PORT}`);
    logger.info(`WebSocket server available at ws://localhost:${PORT}/ws`);
    logger.info(`API documentation available at http://localhost:${PORT}/api/docs`);
  });

  return httpServer;
}

export async function stopServer(): Promise<void> {
  // Stop health check scheduler
  if (healthCheckInterval) {
    clearInterval(healthCheckInterval);
    healthCheckInterval = null;
  }

  // Stop the orchestrator
  await stopOrchestrator();

  closeWebSocketServer();
  closeRateLimiterRedis();
  await stopRunWorker();
  await stopEvaluationWorker();
  await stopFeatureRequestWorker();
  await stopPmMonitorWorker();
  httpServer.close();
}

export { app, httpServer };

// Start server if running directly
// Handle both Unix and Windows path formats
const isMainModule = process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1]);
if (isMainModule) {
  void startServer();
}
