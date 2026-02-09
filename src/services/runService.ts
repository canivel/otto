/**
 * Run service
 * Handles run operations including creating, listing, and getting run details
 */

import { eq, and, desc, count, inArray } from 'drizzle-orm';
import { getDb } from '../db/index.js';
import {
  runs,
  stories,
  prds,
  auditLogs,
  type Run,
  type NewRun,
} from '../db/schema/index.js';
import { enqueueRunJob, type RunJobData } from '../queues/runQueue.js';

/**
 * Run status type
 */
export type RunStatus = 'pending' | 'running' | 'success' | 'failed' | 'cancelled';

/**
 * Agent type
 */
export type AgentType = 'claude' | 'openai';

/**
 * Options for listing runs with pagination
 */
export interface ListRunsOptions {
  projectId: string;
  limit?: number | undefined;
  offset?: number | undefined;
  status?: RunStatus | undefined;
}

/**
 * Result of listing runs with pagination info
 */
export interface ListRunsResult {
  runs: Run[];
  total: number;
  limit: number;
  offset: number;
}

/**
 * Data for creating a new run
 */
export interface CreateRunData {
  projectId: string;
  storyId?: string;
  agent?: AgentType;
}

/**
 * Audit log context for recording mutations
 */
export interface AuditContext {
  userId: string;
  orgId: string;
  ipAddress?: string;
}

/**
 * Log an audit event for run mutations
 */
async function logAuditEvent(
  context: AuditContext,
  action: string,
  resourceId: string,
  metadata?: Record<string, unknown>
): Promise<void> {
  const db = getDb();
  await db.insert(auditLogs).values({
    orgId: context.orgId,
    userId: context.userId,
    action,
    resourceType: 'run',
    resourceId,
    metadata,
    ipAddress: context.ipAddress,
  });
}

/**
 * Get the current PRD ID for a project
 *
 * @param projectId - Project ID
 * @returns Current PRD ID or null if no PRD exists
 */
async function getCurrentPrdId(projectId: string): Promise<string | null> {
  const db = getDb();

  const result = await db
    .select({ id: prds.id })
    .from(prds)
    .where(eq(prds.projectId, projectId))
    .orderBy(desc(prds.version))
    .limit(1);

  return result[0]?.id ?? null;
}

/**
 * Get the next open story for a project
 * Returns the first story that is 'open' (or 'in_progress' with failed run)
 * and has all dependencies completed
 *
 * @param projectId - Project ID
 * @returns Story ID (UUID) or null if no open stories
 */
export async function getNextOpenStory(projectId: string): Promise<string | null> {
  const db = getDb();

  // Get current PRD for the project
  const prdId = await getCurrentPrdId(projectId);
  if (!prdId) {
    return null;
  }

  // Get all stories for this PRD
  const allStories = await db
    .select()
    .from(stories)
    .where(eq(stories.prdId, prdId))
    .orderBy(stories.storyId);

  // Create a map of storyId to status for dependency checking
  const storyStatusMap = new Map<string, string>();
  for (const story of allStories) {
    storyStatusMap.set(story.storyId, story.status);
  }

  // Get all failed runs to check for stories that can be retried
  const failedRunStoryIds = new Set<string>();
  const allRuns = await db
    .select({ storyId: runs.storyId, status: runs.status })
    .from(runs)
    .where(eq(runs.projectId, projectId));

  // Group runs by storyId and check if the latest run failed
  const runsByStory = new Map<string, string[]>();
  for (const run of allRuns) {
    if (run.storyId) {
      const statuses = runsByStory.get(run.storyId) ?? [];
      statuses.push(run.status);
      runsByStory.set(run.storyId, statuses);
    }
  }

  // Mark stories as retriable if they have a failed run and no successful/running runs
  for (const [storyId, statuses] of runsByStory.entries()) {
    const hasSuccess = statuses.includes('success');
    const hasRunning = statuses.includes('running') || statuses.includes('pending');
    const hasFailed = statuses.includes('failed');
    if (hasFailed && !hasSuccess && !hasRunning) {
      failedRunStoryIds.add(storyId);
    }
  }

  // Find the first eligible story (open OR in_progress with failed run) whose dependencies are all done
  for (const story of allStories) {
    // Skip stories that are done or have running/pending runs
    if (story.status === 'done') {
      continue;
    }

    // Story is eligible if it's open OR if it's in_progress with a failed run
    const isOpen = story.status === 'open';
    const isRetriable = story.status === 'in_progress' && failedRunStoryIds.has(story.id);

    if (!isOpen && !isRetriable) {
      continue;
    }

    // Check if all dependencies are done
    const dependsOn = story.dependsOn ?? [];
    const allDepsDone = dependsOn.every((depId) => {
      const depStatus = storyStatusMap.get(depId);
      return depStatus === 'done';
    });

    if (allDepsDone) {
      return story.id;
    }
  }

  return null;
}

/**
 * Check if a story exists and belongs to the project
 *
 * @param storyId - Story UUID
 * @param projectId - Project ID
 * @returns true if story exists and belongs to project
 */
export async function storyExistsInProject(
  storyId: string,
  projectId: string
): Promise<boolean> {
  const db = getDb();

  // Get current PRD for the project
  const prdId = await getCurrentPrdId(projectId);
  if (!prdId) {
    return false;
  }

  const result = await db
    .select({ id: stories.id })
    .from(stories)
    .where(and(eq(stories.id, storyId), eq(stories.prdId, prdId)))
    .limit(1);

  return result.length > 0;
}

/**
 * Validate agent type value
 *
 * @param agent - Agent to validate
 * @returns true if valid, false otherwise
 */
export function isValidAgent(agent: unknown): agent is AgentType {
  return typeof agent === 'string' && ['claude', 'openai'].includes(agent);
}

/**
 * Validate run status value
 *
 * @param status - Status to validate
 * @returns true if valid, false otherwise
 */
export function isValidRunStatus(status: unknown): status is RunStatus {
  return (
    typeof status === 'string' &&
    ['pending', 'running', 'success', 'failed', 'cancelled'].includes(status)
  );
}

/**
 * List runs for a project with pagination
 *
 * @param options - Listing options including projectId, limit, offset, status filter
 * @returns Paginated list of runs
 */
export async function listRuns(options: ListRunsOptions): Promise<ListRunsResult> {
  const db = getDb();
  const { projectId, limit = 20, offset = 0, status } = options;

  // Build where conditions
  const conditions = [eq(runs.projectId, projectId)];
  if (status) {
    conditions.push(eq(runs.status, status));
  }

  // Get runs with pagination
  const runList = await db
    .select()
    .from(runs)
    .where(and(...conditions))
    .orderBy(desc(runs.createdAt))
    .limit(limit)
    .offset(offset);

  // Get total count
  const countResult = await db
    .select({ value: count() })
    .from(runs)
    .where(and(...conditions));

  const total = countResult[0]?.value ?? 0;

  return {
    runs: runList,
    total,
    limit,
    offset,
  };
}

/**
 * Get a run by ID
 *
 * @param id - Run ID
 * @returns Run or null if not found
 */
export async function getRunById(id: string): Promise<Run | null> {
  const db = getDb();

  const result = await db
    .select()
    .from(runs)
    .where(eq(runs.id, id))
    .limit(1);

  return result[0] ?? null;
}

/**
 * Get a run by ID within a specific project
 *
 * @param id - Run ID
 * @param projectId - Project ID
 * @returns Run or null if not found or not in project
 */
export async function getRunByIdInProject(
  id: string,
  projectId: string
): Promise<Run | null> {
  const db = getDb();

  const result = await db
    .select()
    .from(runs)
    .where(and(eq(runs.id, id), eq(runs.projectId, projectId)))
    .limit(1);

  return result[0] ?? null;
}

/**
 * Create a new run
 *
 * @param data - Run data including projectId, optional storyId and agent
 * @param defaultAgent - Default agent from project settings
 * @param context - Audit context for logging
 * @returns Created run
 * @throws Error if no open stories and storyId not provided
 */
export async function createRun(
  data: CreateRunData,
  defaultAgent: AgentType,
  context: AuditContext
): Promise<Run> {
  const db = getDb();

  // Determine which story to use
  let storyId = data.storyId;
  if (!storyId) {
    // Auto-select next open story
    const nextStoryId = await getNextOpenStory(data.projectId);
    if (!nextStoryId) {
      const error = new Error('No open stories available for this project');
      (error as Error & { code: string }).code = 'NO_OPEN_STORIES';
      throw error;
    }
    storyId = nextStoryId;
  } else {
    // Validate provided storyId exists in project
    const exists = await storyExistsInProject(storyId, data.projectId);
    if (!exists) {
      const error = new Error('Story not found in project');
      (error as Error & { code: string }).code = 'STORY_NOT_FOUND';
      throw error;
    }
  }

  // Determine which agent to use
  const agent = data.agent ?? defaultAgent;

  // Create the run with pending status
  const newRun: NewRun = {
    projectId: data.projectId,
    storyId,
    agent,
    status: 'pending',
    metadata: {},
  };

  const inserted = await db.insert(runs).values(newRun).returning();

  const run = inserted[0];
  if (!run) {
    throw new Error('Failed to create run');
  }

  // Log audit event
  await logAuditEvent(context, 'run.create', run.id, {
    projectId: run.projectId,
    storyId: run.storyId,
    agent: run.agent,
  });

  // Queue the run job for processing
  const jobData: RunJobData = {
    runId: run.id,
    projectId: run.projectId,
    storyId: run.storyId,
    agent: run.agent,
  };
  await enqueueRunJob(jobData);

  return run;
}

/**
 * Get active (running) runs for a project
 * Returns runs that are currently in 'running' or 'pending' status
 *
 * @param projectId - Project ID
 * @returns List of active runs with story information
 */
export async function getActiveRuns(projectId: string): Promise<Array<{
  runId: string;
  storyId: string | null;
  agent: string;
  status: string;
  startedAt: Date | null;
  lastHeartbeatAt: Date | null;
  podName: string | null;
}>> {
  const db = getDb();

  const activeRuns = await db
    .select({
      runId: runs.id,
      storyId: runs.storyId,
      agent: runs.agent,
      status: runs.status,
      startedAt: runs.startedAt,
      lastHeartbeatAt: runs.lastHeartbeatAt,
      podName: runs.podName,
    })
    .from(runs)
    .where(
      and(
        eq(runs.projectId, projectId),
        // Running or pending status - use inArray for multiple statuses
        inArray(runs.status, ['running', 'pending'])
      )
    )
    .orderBy(desc(runs.startedAt));

  return activeRuns;
}

/**
 * Cancel a run that is in pending or running state
 *
 * @param runId - Run ID to cancel
 * @param context - Audit context for logging
 * @returns Updated run or null if not found
 * @throws Error if run cannot be cancelled (already completed)
 */
export async function cancelRun(
  runId: string,
  context: AuditContext
): Promise<Run | null> {
  const db = getDb();

  // Get the current run
  const result = await db
    .select()
    .from(runs)
    .where(eq(runs.id, runId))
    .limit(1);

  const run = result[0];
  if (!run) {
    return null;
  }

  // Check if run can be cancelled
  if (run.status === 'success' || run.status === 'failed' || run.status === 'cancelled') {
    const error = new Error(`Cannot cancel run with status '${run.status}'`);
    (error as Error & { code: string }).code = 'RUN_NOT_CANCELLABLE';
    throw error;
  }

  // Update run status to cancelled
  const updated = await db
    .update(runs)
    .set({
      status: 'cancelled',
      completedAt: new Date(),
      errorMessage: 'Run was cancelled by user',
    })
    .where(eq(runs.id, runId))
    .returning();

  const cancelledRun = updated[0];
  if (!cancelledRun) {
    throw new Error('Failed to cancel run');
  }

  // Log audit event
  await logAuditEvent(context, 'run.cancel', runId, {
    projectId: run.projectId,
    storyId: run.storyId,
    previousStatus: run.status,
  });

  return cancelledRun;
}
