/**
 * Feature Request Processing Queue
 * Manages BullMQ queue for processing feature requests into mini-PRDs and stories
 */

import { Queue, QueueEvents } from 'bullmq';
import { config } from '../config/index.js';

/**
 * Job data for feature request processing
 */
export interface FeatureRequestJobData {
  featureRequestId: string;
  projectId: string;
  orgId: string;
  userId: string;
}

/**
 * Job result after processing
 */
export interface FeatureRequestJobResult {
  featureRequestId: string;
  status: 'success' | 'failed';
  prdId?: string;
  storiesCreated?: number;
  errorMessage?: string;
}

/**
 * Queue name for feature request processing
 */
export const FEATURE_REQUEST_QUEUE_NAME = 'feature-request-queue';

/**
 * Default job options for feature request processing
 */
export const DEFAULT_JOB_OPTIONS = {
  attempts: 3,
  backoff: {
    type: 'exponential' as const,
    delay: 10000, // Start with 10 seconds
  },
  removeOnComplete: {
    age: 24 * 3600, // Keep completed jobs for 24 hours
    count: 500,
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
    maxRetriesPerRequest: null,
  };
}

// Singleton instances
let featureRequestQueue: Queue<FeatureRequestJobData, FeatureRequestJobResult> | null = null;
let queueEvents: QueueEvents | null = null;

/**
 * Get or create the feature request queue
 */
export function getFeatureRequestQueue(): Queue<FeatureRequestJobData, FeatureRequestJobResult> {
  if (!featureRequestQueue) {
    featureRequestQueue = new Queue<FeatureRequestJobData, FeatureRequestJobResult>(
      FEATURE_REQUEST_QUEUE_NAME,
      {
        connection: getConnectionOptions(),
        defaultJobOptions: DEFAULT_JOB_OPTIONS,
      }
    );
  }
  return featureRequestQueue;
}

/**
 * Get or create queue events for listening to job events
 */
export function getFeatureRequestQueueEvents(): QueueEvents {
  if (!queueEvents) {
    queueEvents = new QueueEvents(FEATURE_REQUEST_QUEUE_NAME, {
      connection: getConnectionOptions(),
    });
  }
  return queueEvents;
}

/**
 * Add a feature request job to the queue
 */
export async function enqueueFeatureRequestJob(
  jobData: FeatureRequestJobData
): Promise<string> {
  const queue = getFeatureRequestQueue();
  const job = await queue.add(`fr-${jobData.featureRequestId}`, jobData, {
    jobId: jobData.featureRequestId,
  });
  return job.id ?? jobData.featureRequestId;
}

/**
 * Get job state
 */
export async function getFeatureRequestJobState(
  featureRequestId: string
): Promise<string | null> {
  const queue = getFeatureRequestQueue();
  const job = await queue.getJob(featureRequestId);
  if (!job) {
    return null;
  }
  return await job.getState();
}

/**
 * Close all queue connections
 */
export async function closeFeatureRequestQueueConnections(): Promise<void> {
  if (queueEvents) {
    await queueEvents.close();
    queueEvents = null;
  }
  if (featureRequestQueue) {
    await featureRequestQueue.close();
    featureRequestQueue = null;
  }
}

export { getConnectionOptions };
