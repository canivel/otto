/**
 * Run worker
 * Processes run jobs from the BullMQ queue
 */

/* eslint-disable no-console */

import { Worker, Job } from 'bullmq';
import { eq } from 'drizzle-orm';
import { getDb } from '../db/index.js';
import { runs } from '../db/schema/index.js';
import {
  getConnectionOptions,
  type RunJobData,
  type RunJobResult,
  RUN_QUEUE_NAME,
} from '../queues/runQueue.js';

/**
 * Worker instance singleton
 */
let runWorker: Worker<RunJobData, RunJobResult> | null = null;

/**
 * Update run status in the database
 *
 * @param runId - Run ID
 * @param status - New status
 * @param additionalFields - Optional additional fields to update
 */
async function updateRunStatus(
  runId: string,
  status: 'pending' | 'running' | 'success' | 'failed' | 'cancelled',
  additionalFields?: {
    startedAt?: Date;
    completedAt?: Date;
    durationMs?: number;
    errorMessage?: string;
    tokensUsed?: number;
    commitSha?: string;
  }
): Promise<void> {
  const db = getDb();
  await db
    .update(runs)
    .set({
      status,
      ...additionalFields,
    })
    .where(eq(runs.id, runId));
}

/**
 * Process a run job
 * This is the main job processor that handles agent execution
 *
 * @param job - BullMQ job containing run data
 * @returns Job result with status and details
 */
async function processRunJob(
  job: Job<RunJobData, RunJobResult>
): Promise<RunJobResult> {
  const { runId, projectId, storyId, agent } = job.data;

  // Update run status to 'running' and set startedAt
  const startTime = new Date();
  await updateRunStatus(runId, 'running', { startedAt: startTime });

  // Update progress: job picked up
  await job.updateProgress(10);

  try {
    // Placeholder for actual agent execution logic
    // This will be implemented in US-019 (Kubernetes pod execution)
    // and US-021 (Prompt generation for runs)

    // For now, we simulate the worker picking up the job
    // and marking it as running with progress updates

    // Update progress: setting up execution environment
    await job.updateProgress(20);

    // Log job info (for debugging/monitoring)
    console.log(`[RunWorker] Processing run ${runId}`, {
      projectId,
      storyId,
      agent,
      attemptNumber: job.attemptsMade + 1,
    });

    // Update progress: execution in progress
    await job.updateProgress(50);

    // TODO: US-019 will implement actual pod execution here
    // TODO: US-021 will implement prompt generation here
    // TODO: US-022 will implement log streaming here
    // TODO: US-023 will implement git commit on success here

    // For now, return a placeholder result
    // Actual implementation will come in future stories
    const endTime = new Date();
    const durationMs = endTime.getTime() - startTime.getTime();

    // Update progress: completing
    await job.updateProgress(90);

    // Note: We don't update to 'success' here because the actual
    // agent execution is not yet implemented. The run stays in
    // 'running' status until actual execution completes.
    // Future stories will complete the implementation.

    await job.updateProgress(100);

    return {
      runId,
      status: 'success',
      durationMs,
    };
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : 'Unknown error';

    // Check if this is a transient failure that should be retried
    const isTransientError = isTransientFailure(error);

    if (isTransientError && job.attemptsMade < (job.opts.attempts ?? 3) - 1) {
      // Let BullMQ retry the job
      throw error;
    }

    // Mark run as failed
    const endTime = new Date();
    const durationMs = endTime.getTime() - startTime.getTime();
    await updateRunStatus(runId, 'failed', {
      completedAt: endTime,
      durationMs,
      errorMessage,
    });

    return {
      runId,
      status: 'failed',
      errorMessage,
      durationMs,
    };
  }
}

/**
 * Check if an error is a transient failure that should be retried
 *
 * @param error - The error to check
 * @returns true if the error is transient and should be retried
 */
function isTransientFailure(error: unknown): boolean {
  if (!(error instanceof Error)) {
    return false;
  }

  // Network/connection errors
  const transientPatterns = [
    /ECONNREFUSED/i,
    /ECONNRESET/i,
    /ETIMEDOUT/i,
    /ENOTFOUND/i,
    /socket hang up/i,
    /network/i,
    /timeout/i,
    /temporary/i,
    /rate limit/i,
    /503/i,
    /502/i,
    /504/i,
  ];

  return transientPatterns.some((pattern) => pattern.test(error.message));
}

/**
 * Create and start the run worker
 *
 * @param concurrency - Number of concurrent jobs to process (default: 5)
 * @returns The worker instance
 */
export function createRunWorker(concurrency = 5): Worker<RunJobData, RunJobResult> {
  if (runWorker) {
    return runWorker;
  }

  runWorker = new Worker<RunJobData, RunJobResult>(
    RUN_QUEUE_NAME,
    processRunJob,
    {
      connection: getConnectionOptions(),
      concurrency,
      limiter: {
        max: 10,
        duration: 1000, // Max 10 jobs per second
      },
    }
  );

  // Set up event handlers
  runWorker.on('completed', (job, result) => {
    console.log(`[RunWorker] Job ${job.id} completed`, {
      runId: result.runId,
      status: result.status,
    });
  });

  runWorker.on('failed', (job, error) => {
    console.error(`[RunWorker] Job ${job?.id} failed`, {
      error: error.message,
      attemptsMade: job?.attemptsMade,
    });
  });

  runWorker.on('error', (error) => {
    console.error('[RunWorker] Worker error:', error);
  });

  runWorker.on('stalled', (jobId) => {
    console.warn(`[RunWorker] Job ${jobId} stalled`);
  });

  return runWorker;
}

/**
 * Get the current worker instance
 *
 * @returns The worker instance or null if not created
 */
export function getRunWorker(): Worker<RunJobData, RunJobResult> | null {
  return runWorker;
}

/**
 * Stop the run worker gracefully
 */
export async function stopRunWorker(): Promise<void> {
  if (runWorker) {
    await runWorker.close();
    runWorker = null;
  }
}

/**
 * Reset worker state (primarily for testing)
 */
export function resetWorkerState(): void {
  runWorker = null;
}

// Export the process function for testing
export { processRunJob, updateRunStatus, isTransientFailure };
