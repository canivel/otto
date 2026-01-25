/**
 * Heartbeat Service
 * Tracks heartbeats and activity timestamps for runs
 */

import { eq } from 'drizzle-orm';
import { getDb } from '../db/index.js';
import { runs, type Run } from '../db/schema/index.js';

/**
 * Heartbeat response with activity timestamps
 */
export interface HeartbeatStatus {
  runId: string;
  lastHeartbeatAt: Date | null;
  lastLogAt: Date | null;
  startedAt: Date | null;
  status: string;
}

/**
 * Record a heartbeat for a run
 * Updates lastHeartbeatAt timestamp
 *
 * @param runId - Run ID
 * @returns Updated run or null if not found
 */
export async function recordHeartbeat(runId: string): Promise<Run | null> {
  const db = getDb();

  const updated = await db
    .update(runs)
    .set({ lastHeartbeatAt: new Date() })
    .where(eq(runs.id, runId))
    .returning();

  return updated[0] ?? null;
}

/**
 * Record log activity for a run
 * Updates lastLogAt timestamp
 *
 * @param runId - Run ID
 * @returns Updated run or null if not found
 */
export async function recordLogActivity(runId: string): Promise<Run | null> {
  const db = getDb();

  const updated = await db
    .update(runs)
    .set({ lastLogAt: new Date() })
    .where(eq(runs.id, runId))
    .returning();

  return updated[0] ?? null;
}

/**
 * Record both heartbeat and log activity for a run
 * Convenience method for pods sending combined updates
 *
 * @param runId - Run ID
 * @returns Updated run or null if not found
 */
export async function recordActivity(runId: string): Promise<Run | null> {
  const db = getDb();
  const now = new Date();

  const updated = await db
    .update(runs)
    .set({
      lastHeartbeatAt: now,
      lastLogAt: now,
    })
    .where(eq(runs.id, runId))
    .returning();

  return updated[0] ?? null;
}

/**
 * Get the last activity information for a run
 *
 * @param runId - Run ID
 * @returns Heartbeat status or null if not found
 */
export async function getLastActivity(runId: string): Promise<HeartbeatStatus | null> {
  const db = getDb();

  const result = await db
    .select({
      id: runs.id,
      lastHeartbeatAt: runs.lastHeartbeatAt,
      lastLogAt: runs.lastLogAt,
      startedAt: runs.startedAt,
      status: runs.status,
    })
    .from(runs)
    .where(eq(runs.id, runId))
    .limit(1);

  const run = result[0];
  if (!run) {
    return null;
  }

  return {
    runId: run.id,
    lastHeartbeatAt: run.lastHeartbeatAt,
    lastLogAt: run.lastLogAt,
    startedAt: run.startedAt,
    status: run.status,
  };
}

/**
 * Update pod information for a run
 *
 * @param runId - Run ID
 * @param podName - Kubernetes pod name
 * @param podNamespace - Kubernetes namespace
 * @returns Updated run or null if not found
 */
export async function updatePodInfo(
  runId: string,
  podName: string,
  podNamespace: string
): Promise<Run | null> {
  const db = getDb();

  const updated = await db
    .update(runs)
    .set({
      podName,
      podNamespace,
      lastHeartbeatAt: new Date(),
    })
    .where(eq(runs.id, runId))
    .returning();

  return updated[0] ?? null;
}

/**
 * Get pod information for a run
 *
 * @param runId - Run ID
 * @returns Pod info or null if not found
 */
export async function getPodInfo(
  runId: string
): Promise<{ podName: string | null; podNamespace: string | null } | null> {
  const db = getDb();

  const result = await db
    .select({
      podName: runs.podName,
      podNamespace: runs.podNamespace,
    })
    .from(runs)
    .where(eq(runs.id, runId))
    .limit(1);

  return result[0] ?? null;
}

/**
 * Clear pod information when a run completes or is cancelled
 *
 * @param runId - Run ID
 * @returns Updated run or null if not found
 */
export async function clearPodInfo(runId: string): Promise<Run | null> {
  const db = getDb();

  const updated = await db
    .update(runs)
    .set({
      podName: null,
      podNamespace: null,
    })
    .where(eq(runs.id, runId))
    .returning();

  return updated[0] ?? null;
}
