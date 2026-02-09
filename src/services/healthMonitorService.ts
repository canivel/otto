/**
 * Health Monitor Service
 * Detects stuck runs and manages auto-recovery
 */

import { eq, and, or, lt, isNull, sql } from 'drizzle-orm';
import { getDb } from '../db/index.js';
import {
  runs,
  systemHealthEvents,
  type Run,
  type SystemHealthEvent,
  type HealthEventType,
} from '../db/schema/index.js';
import { enqueueRunJob, getRunQueue, getJobState } from '../queues/runQueue.js';
import { deletePod, getOrgNamespace } from './k8sService.js';
import { projects } from '../db/schema/index.js';
import { cleanupStaleAssignments } from './agentCapacityService.js';

/**
 * Configuration thresholds for stuck detection
 */
export const HEALTH_THRESHOLDS = {
  /** Max time a run can be pending before considered stuck (10 minutes) */
  PENDING_STUCK_MINUTES: 10,
  /** Max time without logs before running job considered stuck (30 minutes) */
  RUNNING_NO_LOGS_MINUTES: 30,
  /** Max time without heartbeat before considered stuck (20 minutes) */
  HEARTBEAT_TIMEOUT_MINUTES: 20,
  /** Maximum number of recovery attempts per run */
  MAX_RECOVERY_ATTEMPTS: 3,
};

/**
 * Stuck run with detection reason
 */
export interface StuckRun {
  run: Run;
  reason: 'pending_timeout' | 'no_logs' | 'no_heartbeat';
  stuckSince: Date;
  minutesStuck: number;
}

/**
 * Health summary for the system
 */
export interface HealthSummary {
  status: 'healthy' | 'warning' | 'critical';
  stuckRunCount: number;
  pendingRunCount: number;
  runningRunCount: number;
  recentRecoveries: number;
  recentFailures: number;
}

/**
 * Recovery result
 */
export interface RecoveryResult {
  success: boolean;
  action: 'requeued' | 'cancelled' | 'none';
  newRunId?: string | undefined;
  error?: string | undefined;
}

/**
 * Log a health event to the database
 */
export async function logHealthEvent(
  eventType: HealthEventType,
  details: {
    runId?: string | undefined;
    projectId?: string | undefined;
    orgId?: string | undefined;
    reason?: string | undefined;
    action?: string | undefined;
    error?: string | undefined;
    [key: string]: unknown;
  }
): Promise<SystemHealthEvent> {
  const db = getDb();

  const inserted = await db
    .insert(systemHealthEvents)
    .values({
      eventType,
      runId: details.runId,
      projectId: details.projectId,
      orgId: details.orgId,
      details,
    })
    .returning();

  const event = inserted[0];
  if (!event) {
    throw new Error('Failed to log health event');
  }

  return event;
}

/**
 * Get runs that are stuck in pending state
 * A run is stuck in pending if:
 * - Status is 'pending'
 * - Created more than PENDING_STUCK_MINUTES ago
 */
export async function getStuckPendingRuns(): Promise<StuckRun[]> {
  const db = getDb();
  const threshold = new Date(Date.now() - HEALTH_THRESHOLDS.PENDING_STUCK_MINUTES * 60 * 1000);

  const stuckRuns = await db
    .select()
    .from(runs)
    .where(
      and(
        eq(runs.status, 'pending'),
        lt(runs.createdAt, threshold)
      )
    );

  return stuckRuns.map((run) => ({
    run,
    reason: 'pending_timeout' as const,
    stuckSince: run.createdAt,
    minutesStuck: Math.floor((Date.now() - run.createdAt.getTime()) / 60000),
  }));
}

/**
 * Get runs that are stuck in running state
 * A run is stuck in running if:
 * - Status is 'running'
 * - No logs for more than RUNNING_NO_LOGS_MINUTES
 * OR
 * - No heartbeat for more than HEARTBEAT_TIMEOUT_MINUTES
 */
export async function getStuckRunningRuns(): Promise<StuckRun[]> {
  const db = getDb();
  const noLogsThreshold = new Date(Date.now() - HEALTH_THRESHOLDS.RUNNING_NO_LOGS_MINUTES * 60 * 1000);
  const heartbeatThreshold = new Date(Date.now() - HEALTH_THRESHOLDS.HEARTBEAT_TIMEOUT_MINUTES * 60 * 1000);

  const stuckRuns = await db
    .select()
    .from(runs)
    .where(
      and(
        eq(runs.status, 'running'),
        or(
          // No logs threshold - either null lastLogAt or older than threshold
          and(
            isNull(runs.lastLogAt),
            lt(runs.startedAt!, noLogsThreshold)
          ),
          lt(runs.lastLogAt!, noLogsThreshold),
          // Heartbeat threshold - either null or older than threshold
          and(
            isNull(runs.lastHeartbeatAt),
            lt(runs.startedAt!, heartbeatThreshold)
          ),
          lt(runs.lastHeartbeatAt!, heartbeatThreshold)
        )
      )
    );

  return stuckRuns.map((run) => {
    // Determine the most specific reason
    let reason: 'no_logs' | 'no_heartbeat' = 'no_logs';
    let stuckSince = run.lastLogAt ?? run.startedAt ?? run.createdAt;

    if (run.lastHeartbeatAt) {
      if (run.lastHeartbeatAt < heartbeatThreshold) {
        reason = 'no_heartbeat';
        stuckSince = run.lastHeartbeatAt;
      }
    } else if (!run.lastLogAt || run.lastLogAt < noLogsThreshold) {
      reason = 'no_logs';
      stuckSince = run.lastLogAt ?? run.startedAt ?? run.createdAt;
    }

    return {
      run,
      reason,
      stuckSince,
      minutesStuck: Math.floor((Date.now() - stuckSince.getTime()) / 60000),
    };
  });
}

/**
 * Get all stuck runs (both pending and running)
 */
export async function getStuckRuns(): Promise<StuckRun[]> {
  const [pendingStuck, runningStuck] = await Promise.all([
    getStuckPendingRuns(),
    getStuckRunningRuns(),
  ]);

  return [...pendingStuck, ...runningStuck].sort(
    (a, b) => b.minutesStuck - a.minutesStuck
  );
}

/**
 * Check if a specific run is stuck
 */
export async function isRunStuck(runId: string): Promise<StuckRun | null> {
  const db = getDb();

  const result = await db
    .select()
    .from(runs)
    .where(eq(runs.id, runId))
    .limit(1);

  const run = result[0];
  if (!run) {
    return null;
  }

  // Check pending timeout
  if (run.status === 'pending') {
    const threshold = new Date(Date.now() - HEALTH_THRESHOLDS.PENDING_STUCK_MINUTES * 60 * 1000);
    if (run.createdAt < threshold) {
      return {
        run,
        reason: 'pending_timeout',
        stuckSince: run.createdAt,
        minutesStuck: Math.floor((Date.now() - run.createdAt.getTime()) / 60000),
      };
    }
  }

  // Check running stuck
  if (run.status === 'running') {
    const noLogsThreshold = new Date(Date.now() - HEALTH_THRESHOLDS.RUNNING_NO_LOGS_MINUTES * 60 * 1000);
    const heartbeatThreshold = new Date(Date.now() - HEALTH_THRESHOLDS.HEARTBEAT_TIMEOUT_MINUTES * 60 * 1000);

    // Check heartbeat first (more critical)
    if (run.lastHeartbeatAt && run.lastHeartbeatAt < heartbeatThreshold) {
      return {
        run,
        reason: 'no_heartbeat',
        stuckSince: run.lastHeartbeatAt,
        minutesStuck: Math.floor((Date.now() - run.lastHeartbeatAt.getTime()) / 60000),
      };
    }

    // Check logs
    const lastLogTime = run.lastLogAt ?? run.startedAt ?? run.createdAt;
    if (lastLogTime < noLogsThreshold) {
      return {
        run,
        reason: 'no_logs',
        stuckSince: lastLogTime,
        minutesStuck: Math.floor((Date.now() - lastLogTime.getTime()) / 60000),
      };
    }
  }

  return null;
}

/**
 * Attempt to recover a stuck run
 *
 * Recovery strategy:
 * 1. If pending and no BullMQ job exists, re-queue
 * 2. If pending and job exists but stale, remove and re-queue
 * 3. If running but no activity, cancel and create new run
 * 4. If max recovery attempts reached, mark as failed
 */
export async function recoverStuckRun(runId: string): Promise<RecoveryResult> {
  const db = getDb();

  // Get the run
  const result = await db
    .select()
    .from(runs)
    .where(eq(runs.id, runId))
    .limit(1);

  const run = result[0];
  if (!run) {
    return { success: false, action: 'none', error: 'Run not found' };
  }

  // Check if max recovery attempts reached
  const recoveryAttempts = run.recoveryAttempts ?? 0;
  if (recoveryAttempts >= HEALTH_THRESHOLDS.MAX_RECOVERY_ATTEMPTS) {
    // Mark as failed
    await db
      .update(runs)
      .set({
        status: 'failed',
        completedAt: new Date(),
        errorMessage: `Run failed after ${HEALTH_THRESHOLDS.MAX_RECOVERY_ATTEMPTS} recovery attempts`,
      })
      .where(eq(runs.id, runId));

    await logHealthEvent('recovery_failed', {
      runId,
      projectId: run.projectId,
      reason: 'max_attempts_reached',
      attempts: recoveryAttempts,
    });

    return { success: false, action: 'cancelled', error: 'Max recovery attempts reached' };
  }

  // Log recovery attempt
  await logHealthEvent('recovery_attempted', {
    runId,
    projectId: run.projectId,
    status: run.status,
    attempt: recoveryAttempts + 1,
  });

  // Increment recovery attempts
  await db
    .update(runs)
    .set({ recoveryAttempts: recoveryAttempts + 1 })
    .where(eq(runs.id, runId));

  try {
    if (run.status === 'pending') {
      return await recoverPendingRun(run);
    } else if (run.status === 'running') {
      return await recoverRunningRun(run);
    }

    return { success: false, action: 'none', error: `Cannot recover run with status: ${run.status}` };
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : 'Unknown error';

    await logHealthEvent('recovery_failed', {
      runId,
      projectId: run.projectId,
      error: errorMessage,
    });

    return { success: false, action: 'none', error: errorMessage };
  }
}

/**
 * Recover a stuck pending run
 */
async function recoverPendingRun(run: Run): Promise<RecoveryResult> {
  const queue = getRunQueue();

  // Check if BullMQ job exists
  const jobState = await getJobState(run.id);

  if (!jobState || jobState === 'failed' || jobState === 'unknown') {
    // No job or failed job - re-queue
    await enqueueRunJob({
      runId: run.id,
      projectId: run.projectId,
      storyId: run.storyId,
      agent: run.agent,
    });

    await logHealthEvent('recovery_succeeded', {
      runId: run.id,
      projectId: run.projectId,
      action: 'requeued',
      previousJobState: jobState ?? 'none',
    });

    return { success: true, action: 'requeued' };
  }

  // Job exists but might be stale - try to remove and re-queue
  if (jobState === 'waiting' || jobState === 'delayed') {
    const job = await queue.getJob(run.id);
    if (job) {
      await job.remove();
    }

    await enqueueRunJob({
      runId: run.id,
      projectId: run.projectId,
      storyId: run.storyId,
      agent: run.agent,
    });

    await logHealthEvent('recovery_succeeded', {
      runId: run.id,
      projectId: run.projectId,
      action: 'requeued',
      previousJobState: jobState,
    });

    return { success: true, action: 'requeued' };
  }

  // Job is active, let it continue
  return { success: false, action: 'none', error: `Job is ${jobState}, cannot recover` };
}

/**
 * Recover a stuck running run
 */
async function recoverRunningRun(run: Run): Promise<RecoveryResult> {
  const db = getDb();

  // Cancel the current run and clean up the K8s pod.
  // The orchestrator will pick up the story and create a new run on its next cycle.
  await db
    .update(runs)
    .set({
      status: 'failed',
      completedAt: new Date(),
      errorMessage: 'Run cancelled due to inactivity - auto-recovery triggered',
    })
    .where(eq(runs.id, run.id));

  // Clean up the K8s pod to prevent orphan pods
  try {
    const project = await db
      .select({ orgId: projects.orgId })
      .from(projects)
      .where(eq(projects.id, run.projectId))
      .limit(1);
    if (project[0]) {
      const ns = getOrgNamespace(project[0].orgId);
      await deletePod(`run-${run.id}`, ns).catch(() => {});
    }
  } catch {
    // Pod cleanup is best-effort
  }

  await logHealthEvent('recovery_succeeded', {
    runId: run.id,
    projectId: run.projectId,
    action: 'cancelled_for_orchestrator_retry',
  });

  return { success: true, action: 'requeued' };
}

/**
 * Get system health summary
 */
export async function getHealthSummary(): Promise<HealthSummary> {
  const db = getDb();

  // Get stuck runs
  const stuckRuns = await getStuckRuns();
  const stuckRunCount = stuckRuns.length;

  // Get pending and running counts
  const statusCounts = await db
    .select({
      status: runs.status,
      count: sql<number>`count(*)::int`,
    })
    .from(runs)
    .where(or(eq(runs.status, 'pending'), eq(runs.status, 'running')))
    .groupBy(runs.status);

  const pendingRunCount = statusCounts.find((s) => s.status === 'pending')?.count ?? 0;
  const runningRunCount = statusCounts.find((s) => s.status === 'running')?.count ?? 0;

  // Get recent recovery events (last hour)
  const oneHourAgo = new Date(Date.now() - 60 * 60 * 1000);
  const recentEvents = await db
    .select({
      eventType: systemHealthEvents.eventType,
      count: sql<number>`count(*)::int`,
    })
    .from(systemHealthEvents)
    .where(
      and(
        sql`${systemHealthEvents.createdAt} > ${oneHourAgo}`,
        or(
          eq(systemHealthEvents.eventType, 'recovery_succeeded'),
          eq(systemHealthEvents.eventType, 'recovery_failed')
        )
      )
    )
    .groupBy(systemHealthEvents.eventType);

  const recentRecoveries = recentEvents.find((e) => e.eventType === 'recovery_succeeded')?.count ?? 0;
  const recentFailures = recentEvents.find((e) => e.eventType === 'recovery_failed')?.count ?? 0;

  // Determine overall status
  let status: 'healthy' | 'warning' | 'critical' = 'healthy';
  if (stuckRunCount > 5 || recentFailures > 3) {
    status = 'critical';
  } else if (stuckRunCount > 0 || recentFailures > 0) {
    status = 'warning';
  }

  return {
    status,
    stuckRunCount,
    pendingRunCount,
    runningRunCount,
    recentRecoveries,
    recentFailures,
  };
}

/**
 * Run health check cycle
 * Detects stuck runs and attempts auto-recovery
 */
export async function runHealthCheck(): Promise<{
  stuckRunsDetected: number;
  recoveriesAttempted: number;
  recoveriesSucceeded: number;
}> {
  const stuckRuns = await getStuckRuns();

  let recoveriesAttempted = 0;
  let recoveriesSucceeded = 0;

  for (const stuckRun of stuckRuns) {
    // Log stuck detection
    await logHealthEvent('stuck_run_detected', {
      runId: stuckRun.run.id,
      projectId: stuckRun.run.projectId,
      reason: stuckRun.reason,
      minutesStuck: stuckRun.minutesStuck,
    });

    // Attempt recovery
    recoveriesAttempted++;
    const result = await recoverStuckRun(stuckRun.run.id);
    if (result.success) {
      recoveriesSucceeded++;
    }
  }

  // Clean up stale agent assignments (runs completed but assignment not released)
  try {
    const cleanedUp = await cleanupStaleAssignments();
    if (cleanedUp > 0) {
      console.log(`[HealthMonitor] Cleaned up ${cleanedUp} stale agent assignments`);
    }
  } catch (err) {
    console.warn('[HealthMonitor] Failed to clean up stale assignments:', err);
  }

  return {
    stuckRunsDetected: stuckRuns.length,
    recoveriesAttempted,
    recoveriesSucceeded,
  };
}

/**
 * Get recent health events with pagination
 */
export async function getHealthEvents(options: {
  limit?: number | undefined;
  offset?: number | undefined;
  eventType?: HealthEventType | undefined;
  runId?: string | undefined;
  projectId?: string | undefined;
}): Promise<{ events: SystemHealthEvent[]; total: number }> {
  const db = getDb();
  const { limit = 50, offset = 0, eventType, runId, projectId } = options;

  const conditions = [];
  if (eventType) {
    conditions.push(eq(systemHealthEvents.eventType, eventType));
  }
  if (runId) {
    conditions.push(eq(systemHealthEvents.runId, runId));
  }
  if (projectId) {
    conditions.push(eq(systemHealthEvents.projectId, projectId));
  }

  const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

  const events = await db
    .select()
    .from(systemHealthEvents)
    .where(whereClause)
    .orderBy(sql`${systemHealthEvents.createdAt} DESC`)
    .limit(limit)
    .offset(offset);

  const countResult = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(systemHealthEvents)
    .where(whereClause);

  return {
    events,
    total: countResult[0]?.count ?? 0,
  };
}
