/**
 * Run processing queue
 * Manages BullMQ queue for processing agent runs
 */

import { Queue, QueueEvents } from 'bullmq';
import { config } from '../config/index.js';

/**
 * Job data for run processing
 */
export interface RunJobData {
  runId: string;
  projectId: string;
  storyId: string | null;
  agent: string;
}

/**
 * Job result after processing
 */
export interface RunJobResult {
  runId: string;
  status: 'success' | 'failed';
  commitSha?: string;
  errorMessage?: string;
  tokensUsed?: number;
  durationMs?: number;
}

/**
 * Queue name for run processing
 */
export const RUN_QUEUE_NAME = 'run-queue';

/**
 * Default job options for run processing
 */
export const DEFAULT_JOB_OPTIONS = {
  attempts: 3,
  backoff: {
    type: 'exponential' as const,
    delay: 5000, // Start with 5 seconds, then 10s, then 20s
  },
  removeOnComplete: {
    age: 24 * 3600, // Keep completed jobs for 24 hours
    count: 1000, // Keep max 1000 completed jobs
  },
  removeOnFail: {
    age: 7 * 24 * 3600, // Keep failed jobs for 7 days
  },
};

/**
 * Redis connection options for BullMQ
 * Uses the URL from config and sets required options for BullMQ
 */
function getConnectionOptions(): { url: string; maxRetriesPerRequest: null } {
  return {
    url: config.redisUrl,
    maxRetriesPerRequest: null, // Required for BullMQ
  };
}

// Singleton instances
let runQueue: Queue<RunJobData, RunJobResult> | null = null;
let queueEvents: QueueEvents | null = null;

/**
 * Get or create the run queue
 */
export function getRunQueue(): Queue<RunJobData, RunJobResult> {
  if (!runQueue) {
    runQueue = new Queue<RunJobData, RunJobResult>(RUN_QUEUE_NAME, {
      connection: getConnectionOptions(),
      defaultJobOptions: DEFAULT_JOB_OPTIONS,
    });
  }
  return runQueue;
}

/**
 * Get or create queue events for listening to job events
 */
export function getQueueEvents(): QueueEvents {
  if (!queueEvents) {
    queueEvents = new QueueEvents(RUN_QUEUE_NAME, {
      connection: getConnectionOptions(),
    });
  }
  return queueEvents;
}

/**
 * Add a run job to the queue
 *
 * @param jobData - Run job data
 * @returns Job ID
 */
export async function enqueueRunJob(
  jobData: RunJobData
): Promise<string> {
  const queue = getRunQueue();
  const job = await queue.add(`run-${jobData.runId}`, jobData, {
    jobId: jobData.runId, // Use run ID as job ID for easy lookup
  });
  return job.id ?? jobData.runId;
}

/**
 * Get job progress
 *
 * @param runId - Run ID (also job ID)
 * @returns Job progress percentage (0-100) or null if not found
 */
export async function getJobProgress(runId: string): Promise<number | null> {
  const queue = getRunQueue();
  const job = await queue.getJob(runId);
  if (!job) {
    return null;
  }
  const progress = job.progress;
  if (typeof progress === 'number') {
    return progress;
  }
  return 0;
}

/**
 * Get job state
 *
 * @param runId - Run ID (also job ID)
 * @returns Job state or null if not found
 */
export async function getJobState(
  runId: string
): Promise<string | null> {
  const queue = getRunQueue();
  const job = await queue.getJob(runId);
  if (!job) {
    return null;
  }
  return await job.getState();
}

/**
 * Close all queue connections
 * Should be called during graceful shutdown
 */
export async function closeQueueConnections(): Promise<void> {
  if (queueEvents) {
    await queueEvents.close();
    queueEvents = null;
  }
  if (runQueue) {
    await runQueue.close();
    runQueue = null;
  }
}

/**
 * Reset queue state (primarily for testing)
 */
export function resetQueueState(): void {
  queueEvents = null;
  runQueue = null;
}

/**
 * Get Redis connection options (exported for worker)
 */
export { getConnectionOptions };
