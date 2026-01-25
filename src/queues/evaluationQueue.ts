/**
 * Evaluation processing queue
 * Manages BullMQ queue for PM agent evaluations of completed runs
 */

import { Queue, QueueEvents } from 'bullmq';
import { config } from '../config/index.js';

/**
 * Job data for evaluation processing
 */
export interface EvaluationJobData {
  runId: string;
  projectId: string;
  storyId: string | null;
  pmAgentId: string;
}

/**
 * Job result after evaluation processing
 */
export interface EvaluationJobResult {
  runId: string;
  evaluationId: string;
  outcome: 'approved' | 'needs_revision' | 'rejected' | 'blocked';
  overallScore: number | null;
  triggeredRerun: boolean;
  rerunId?: string | undefined;
  storyReopened?: boolean | undefined;
}

/**
 * Queue name for evaluation processing
 */
export const EVALUATION_QUEUE_NAME = 'evaluation-queue';

/**
 * Default job options for evaluation processing
 */
export const DEFAULT_EVALUATION_JOB_OPTIONS = {
  attempts: 2,
  backoff: {
    type: 'exponential' as const,
    delay: 10000, // Start with 10 seconds, then 20s
  },
  removeOnComplete: {
    age: 24 * 3600, // Keep completed jobs for 24 hours
    count: 500, // Keep max 500 completed jobs
  },
  removeOnFail: {
    age: 7 * 24 * 3600, // Keep failed jobs for 7 days
  },
};

/**
 * Redis connection options for BullMQ
 */
function getConnectionOptions(): { url: string; maxRetriesPerRequest: null } {
  return {
    url: config.redisUrl,
    maxRetriesPerRequest: null, // Required for BullMQ
  };
}

// Singleton instances
let evaluationQueue: Queue<EvaluationJobData, EvaluationJobResult> | null = null;
let queueEvents: QueueEvents | null = null;

/**
 * Get or create the evaluation queue
 */
export function getEvaluationQueue(): Queue<EvaluationJobData, EvaluationJobResult> {
  if (!evaluationQueue) {
    evaluationQueue = new Queue<EvaluationJobData, EvaluationJobResult>(
      EVALUATION_QUEUE_NAME,
      {
        connection: getConnectionOptions(),
        defaultJobOptions: DEFAULT_EVALUATION_JOB_OPTIONS,
      }
    );
  }
  return evaluationQueue;
}

/**
 * Get or create queue events for listening to job events
 */
export function getEvaluationQueueEvents(): QueueEvents {
  if (!queueEvents) {
    queueEvents = new QueueEvents(EVALUATION_QUEUE_NAME, {
      connection: getConnectionOptions(),
    });
  }
  return queueEvents;
}

/**
 * Add an evaluation job to the queue
 *
 * @param jobData - Evaluation job data
 * @returns Job ID
 */
export async function enqueueEvaluationJob(
  jobData: EvaluationJobData
): Promise<string> {
  const queue = getEvaluationQueue();
  const job = await queue.add(`eval-${jobData.runId}`, jobData, {
    jobId: `eval-${jobData.runId}`, // Use prefixed run ID as job ID
  });
  return job.id ?? `eval-${jobData.runId}`;
}

/**
 * Get evaluation job state
 *
 * @param runId - Run ID
 * @returns Job state or null if not found
 */
export async function getEvaluationJobState(
  runId: string
): Promise<string | null> {
  const queue = getEvaluationQueue();
  const job = await queue.getJob(`eval-${runId}`);
  if (!job) {
    return null;
  }
  return await job.getState();
}

/**
 * Close all evaluation queue connections
 * Should be called during graceful shutdown
 */
export async function closeEvaluationQueueConnections(): Promise<void> {
  if (queueEvents) {
    await queueEvents.close();
    queueEvents = null;
  }
  if (evaluationQueue) {
    await evaluationQueue.close();
    evaluationQueue = null;
  }
}

/**
 * Reset queue state (primarily for testing)
 */
export function resetEvaluationQueueState(): void {
  queueEvents = null;
  evaluationQueue = null;
}

/**
 * Get Redis connection options (exported for worker)
 */
export { getConnectionOptions as getEvaluationConnectionOptions };
