/**
 * System Health routes
 * Handles system health monitoring, stuck run detection, and recovery endpoints
 */

import { Router, Request, Response } from 'express';
import { requireOrgContext, type OrgContextRequest } from '../middleware/orgContext.js';
import {
  getStuckRuns,
  getHealthSummary,
  recoverStuckRun,
  getHealthEvents,
  runHealthCheck,
  isRunStuck,
} from '../services/healthMonitorService.js';
import { type HealthEventType } from '../db/schema/index.js';
import {
  getAllQueueMetrics,
  listQueueJobs,
  getQueueJobCounts,
} from '../services/queueMetricsService.js';
import { RUN_QUEUE_NAME } from '../queues/runQueue.js';
import { EVALUATION_QUEUE_NAME } from '../queues/evaluationQueue.js';
import {
  recordHeartbeat,
  getLastActivity,
  updatePodInfo,
} from '../services/heartbeatService.js';
import { getRunById } from '../services/runService.js';
import { getProjectByIdInOrg } from '../services/projectService.js';
import { getMembership } from '../services/organizationService.js';
import { getWarningsForOrg } from '../services/orchestratorService.js';
import { getRemediationActions } from '../services/systemWarningsService.js';

const router = Router();

/**
 * Check if user has admin access (admin or owner role)
 */
function hasAdminAccess(role: string): boolean {
  return role === 'admin' || role === 'owner';
}

/**
 * GET /api/health/system/summary
 * Get overall system health summary
 * Requires admin/owner access
 */
async function getSystemHealthSummaryHandler(req: Request, res: Response): Promise<void> {
  try {
    const orgReq = req as OrgContextRequest;

    // Check admin access
    const membership = await getMembership(orgReq.user.id, orgReq.org.id);
    if (!membership || !hasAdminAccess(membership.role)) {
      res.status(403).json({ error: 'Forbidden', message: 'Admin access required' });
      return;
    }

    const summary = await getHealthSummary();

    res.status(200).json({
      summary: {
        status: summary.status,
        stuckRunCount: summary.stuckRunCount,
        pendingRunCount: summary.pendingRunCount,
        runningRunCount: summary.runningRunCount,
        recentRecoveries: summary.recentRecoveries,
        recentFailures: summary.recentFailures,
      },
      timestamp: new Date().toISOString(),
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to get health summary';
    res.status(500).json({ error: 'GetHealthSummaryFailed', message });
  }
}

/**
 * GET /api/health/system/stuck-runs
 * List all stuck runs with detection details
 * Requires admin/owner access
 */
async function getStuckRunsHandler(req: Request, res: Response): Promise<void> {
  try {
    const orgReq = req as OrgContextRequest;

    // Check admin access
    const membership = await getMembership(orgReq.user.id, orgReq.org.id);
    if (!membership || !hasAdminAccess(membership.role)) {
      res.status(403).json({ error: 'Forbidden', message: 'Admin access required' });
      return;
    }

    const stuckRuns = await getStuckRuns();

    res.status(200).json({
      stuckRuns: stuckRuns.map((sr) => ({
        runId: sr.run.id,
        projectId: sr.run.projectId,
        storyId: sr.run.storyId,
        status: sr.run.status,
        agent: sr.run.agent,
        reason: sr.reason,
        stuckSince: sr.stuckSince.toISOString(),
        minutesStuck: sr.minutesStuck,
        recoveryAttempts: sr.run.recoveryAttempts ?? 0,
        podName: sr.run.podName,
        podNamespace: sr.run.podNamespace,
        createdAt: sr.run.createdAt.toISOString(),
      })),
      total: stuckRuns.length,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to get stuck runs';
    res.status(500).json({ error: 'GetStuckRunsFailed', message });
  }
}

/**
 * POST /api/health/system/runs/:runId/recover
 * Manually trigger recovery for a stuck run
 * Requires admin/owner access
 */
async function recoverRunHandler(req: Request, res: Response): Promise<void> {
  try {
    const orgReq = req as OrgContextRequest;
    const { runId } = req.params;

    if (!runId) {
      res.status(400).json({ error: 'ValidationError', message: 'Run ID is required' });
      return;
    }

    // Check admin access
    const membership = await getMembership(orgReq.user.id, orgReq.org.id);
    if (!membership || !hasAdminAccess(membership.role)) {
      res.status(403).json({ error: 'Forbidden', message: 'Admin access required' });
      return;
    }

    // Verify run exists
    const run = await getRunById(runId);
    if (!run) {
      res.status(404).json({ error: 'NotFound', message: 'Run not found' });
      return;
    }

    // Check if run is actually stuck
    const stuckInfo = await isRunStuck(runId);
    if (!stuckInfo) {
      res.status(400).json({
        error: 'NotStuck',
        message: 'Run is not stuck and does not need recovery',
      });
      return;
    }

    // Attempt recovery
    const result = await recoverStuckRun(runId);

    res.status(200).json({
      success: result.success,
      action: result.action,
      newRunId: result.newRunId,
      error: result.error,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to recover run';
    res.status(500).json({ error: 'RecoverRunFailed', message });
  }
}

/**
 * GET /api/health/system/events
 * Get health events with pagination and filtering
 * Requires admin/owner access
 */
async function getHealthEventsHandler(req: Request, res: Response): Promise<void> {
  try {
    const orgReq = req as OrgContextRequest;
    const { limit, offset, eventType, runId, projectId } = req.query;

    // Check admin access
    const membership = await getMembership(orgReq.user.id, orgReq.org.id);
    if (!membership || !hasAdminAccess(membership.role)) {
      res.status(403).json({ error: 'Forbidden', message: 'Admin access required' });
      return;
    }

    const result = await getHealthEvents({
      limit: limit ? parseInt(limit as string, 10) : undefined,
      offset: offset ? parseInt(offset as string, 10) : undefined,
      eventType: eventType as HealthEventType | undefined,
      runId: runId as string | undefined,
      projectId: projectId as string | undefined,
    });

    res.status(200).json({
      events: result.events.map((e) => ({
        id: e.id,
        eventType: e.eventType,
        runId: e.runId,
        projectId: e.projectId,
        details: e.details,
        createdAt: e.createdAt.toISOString(),
      })),
      total: result.total,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to get health events';
    res.status(500).json({ error: 'GetHealthEventsFailed', message });
  }
}

/**
 * POST /api/health/system/check
 * Trigger a manual health check cycle
 * Requires admin/owner access
 */
async function triggerHealthCheckHandler(req: Request, res: Response): Promise<void> {
  try {
    const orgReq = req as OrgContextRequest;

    // Check admin access
    const membership = await getMembership(orgReq.user.id, orgReq.org.id);
    if (!membership || !hasAdminAccess(membership.role)) {
      res.status(403).json({ error: 'Forbidden', message: 'Admin access required' });
      return;
    }

    const result = await runHealthCheck();

    res.status(200).json({
      stuckRunsDetected: result.stuckRunsDetected,
      recoveriesAttempted: result.recoveriesAttempted,
      recoveriesSucceeded: result.recoveriesSucceeded,
      timestamp: new Date().toISOString(),
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to run health check';
    res.status(500).json({ error: 'HealthCheckFailed', message });
  }
}

/**
 * GET /api/health/system/queues
 * Get queue metrics for all queues
 * Requires admin/owner access
 */
async function getQueueMetricsHandler(req: Request, res: Response): Promise<void> {
  try {
    const orgReq = req as OrgContextRequest;

    // Check admin access
    const membership = await getMembership(orgReq.user.id, orgReq.org.id);
    if (!membership || !hasAdminAccess(membership.role)) {
      res.status(403).json({ error: 'Forbidden', message: 'Admin access required' });
      return;
    }

    const metrics = await getAllQueueMetrics();

    res.status(200).json({
      queues: metrics.queues.map((q) => ({
        name: q.name,
        waiting: q.waiting,
        active: q.active,
        completed: q.completed,
        failed: q.failed,
        delayed: q.delayed,
        paused: q.paused,
        isPaused: q.isPaused,
      })),
      totalWaiting: metrics.totalWaiting,
      totalActive: metrics.totalActive,
      totalFailed: metrics.totalFailed,
      isHealthy: metrics.isHealthy,
      timestamp: new Date().toISOString(),
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to get queue metrics';
    res.status(500).json({ error: 'GetQueueMetricsFailed', message });
  }
}

/**
 * GET /api/health/system/queues/:queueName/jobs
 * List jobs in a queue with filtering
 * Requires admin/owner access
 */
async function listQueueJobsHandler(req: Request, res: Response): Promise<void> {
  try {
    const orgReq = req as OrgContextRequest;
    const { queueName } = req.params;
    const { state, limit, offset } = req.query;

    if (!queueName) {
      res.status(400).json({ error: 'ValidationError', message: 'Queue name is required' });
      return;
    }

    // Validate queue name
    if (queueName !== RUN_QUEUE_NAME && queueName !== EVALUATION_QUEUE_NAME) {
      res.status(400).json({ error: 'ValidationError', message: 'Invalid queue name' });
      return;
    }

    // Validate state
    const validStates = ['waiting', 'active', 'completed', 'failed', 'delayed'];
    const jobState = (state as string) || 'waiting';
    if (!validStates.includes(jobState)) {
      res.status(400).json({ error: 'ValidationError', message: 'Invalid job state' });
      return;
    }

    // Check admin access
    const membership = await getMembership(orgReq.user.id, orgReq.org.id);
    if (!membership || !hasAdminAccess(membership.role)) {
      res.status(403).json({ error: 'Forbidden', message: 'Admin access required' });
      return;
    }

    const [jobs, counts] = await Promise.all([
      listQueueJobs(
        queueName,
        jobState as 'waiting' | 'active' | 'completed' | 'failed' | 'delayed',
        limit ? parseInt(limit as string, 10) : 20,
        offset ? parseInt(offset as string, 10) : 0
      ),
      getQueueJobCounts(queueName),
    ]);

    res.status(200).json({
      jobs: jobs.map((j) => ({
        id: j.id,
        name: j.name,
        state: j.state,
        progress: j.progress,
        attemptsMade: j.attemptsMade,
        processedOn: j.processedOn,
        finishedOn: j.finishedOn,
        data: j.data,
        failedReason: j.failedReason,
      })),
      counts,
      queueName,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to list queue jobs';
    res.status(500).json({ error: 'ListQueueJobsFailed', message });
  }
}

/**
 * POST /api/projects/:projectId/runs/:runId/heartbeat
 * Receive heartbeat from running pod
 * Public endpoint (authenticated via pod token)
 */
async function heartbeatHandler(req: Request, res: Response): Promise<void> {
  try {
    const { projectId, runId } = req.params;
    const { podName, podNamespace } = req.body as {
      podName?: string;
      podNamespace?: string;
    };

    if (!runId || !projectId) {
      res.status(400).json({ error: 'ValidationError', message: 'Run ID and Project ID are required' });
      return;
    }

    // Verify run exists
    const run = await getRunById(runId);
    if (!run || run.projectId !== projectId) {
      res.status(404).json({ error: 'NotFound', message: 'Run not found' });
      return;
    }

    // Update heartbeat and optionally pod info
    if (podName && podNamespace) {
      await updatePodInfo(runId, podName, podNamespace);
    } else {
      await recordHeartbeat(runId);
    }

    res.status(200).json({
      success: true,
      timestamp: new Date().toISOString(),
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to record heartbeat';
    res.status(500).json({ error: 'HeartbeatFailed', message });
  }
}

/**
 * GET /api/projects/:projectId/runs/:runId/activity
 * Get last activity for a run
 */
async function getRunActivityHandler(req: Request, res: Response): Promise<void> {
  try {
    const orgReq = req as OrgContextRequest;
    const { projectId, runId } = req.params;

    if (!runId || !projectId) {
      res.status(400).json({ error: 'ValidationError', message: 'Run ID and Project ID are required' });
      return;
    }

    // Verify project access
    const project = await getProjectByIdInOrg(projectId, orgReq.org.id);
    if (!project) {
      res.status(404).json({ error: 'NotFound', message: 'Project not found' });
      return;
    }

    const activity = await getLastActivity(runId);
    if (!activity) {
      res.status(404).json({ error: 'NotFound', message: 'Run not found' });
      return;
    }

    res.status(200).json({
      runId: activity.runId,
      status: activity.status,
      lastHeartbeatAt: activity.lastHeartbeatAt?.toISOString() ?? null,
      lastLogAt: activity.lastLogAt?.toISOString() ?? null,
      startedAt: activity.startedAt?.toISOString() ?? null,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to get run activity';
    res.status(500).json({ error: 'GetActivityFailed', message });
  }
}

// System health routes (admin only)
router.get('/summary', requireOrgContext, (req: Request, res: Response): void => {
  void getSystemHealthSummaryHandler(req, res);
});

router.get('/stuck-runs', requireOrgContext, (req: Request, res: Response): void => {
  void getStuckRunsHandler(req, res);
});

router.post('/runs/:runId/recover', requireOrgContext, (req: Request, res: Response): void => {
  void recoverRunHandler(req, res);
});

router.get('/events', requireOrgContext, (req: Request, res: Response): void => {
  void getHealthEventsHandler(req, res);
});

router.post('/check', requireOrgContext, (req: Request, res: Response): void => {
  void triggerHealthCheckHandler(req, res);
});

router.get('/queues', requireOrgContext, (req: Request, res: Response): void => {
  void getQueueMetricsHandler(req, res);
});

router.get('/queues/:queueName/jobs', requireOrgContext, (req: Request, res: Response): void => {
  void listQueueJobsHandler(req, res);
});

/**
 * GET /api/health/system/warnings
 * Get all system warnings for the current organization
 * Includes suggested remediation actions
 */
async function getSystemWarningsHandler(req: Request, res: Response): Promise<void> {
  try {
    const orgReq = req as OrgContextRequest;

    const summary = await getWarningsForOrg(orgReq.org.id);

    // Add remediation actions for each warning
    const warningsWithRemediation = summary.warnings.map((warning) => ({
      id: warning.id,
      type: warning.type,
      severity: warning.severity,
      title: warning.title,
      description: warning.description,
      suggestedAction: warning.suggestedAction,
      affectedEntity: warning.affectedEntity,
      metadata: warning.metadata,
      createdAt: warning.createdAt.toISOString(),
      remediation: getRemediationActions(warning),
    }));

    res.status(200).json({
      orgId: summary.orgId,
      totalWarnings: summary.totalWarnings,
      criticalCount: summary.criticalCount,
      warningCount: summary.warningCount,
      infoCount: summary.infoCount,
      warnings: warningsWithRemediation,
      lastCheckedAt: summary.lastCheckedAt.toISOString(),
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to get system warnings';
    res.status(500).json({ error: 'GetWarningsFailed', message });
  }
}

router.get('/warnings', requireOrgContext, (req: Request, res: Response): void => {
  void getSystemWarningsHandler(req, res);
});

// Run heartbeat routes (nested under projects/runs)
const runHealthRouter = Router({ mergeParams: true });

runHealthRouter.post('/heartbeat', (req: Request, res: Response): void => {
  void heartbeatHandler(req, res);
});

runHealthRouter.get('/activity', requireOrgContext, (req: Request, res: Response): void => {
  void getRunActivityHandler(req, res);
});

export { router as systemHealthRouter, runHealthRouter };
