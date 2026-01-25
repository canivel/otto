/**
 * Queue Metrics Service
 * Monitors BullMQ queue health and provides metrics
 */

import { getRunQueue, RUN_QUEUE_NAME } from '../queues/runQueue.js';
import { getEvaluationQueue, EVALUATION_QUEUE_NAME } from '../queues/evaluationQueue.js';
import type { Queue } from 'bullmq';

/**
 * Queue metrics for a single queue
 */
export interface QueueMetrics {
  name: string;
  waiting: number;
  active: number;
  completed: number;
  failed: number;
  delayed: number;
  paused: number;
  isPaused: boolean;
}

/**
 * All queues metrics summary
 */
export interface AllQueueMetrics {
  queues: QueueMetrics[];
  totalWaiting: number;
  totalActive: number;
  totalFailed: number;
  isHealthy: boolean;
}

/**
 * Queue backup threshold configuration
 */
export interface QueueThresholds {
  waitingWarning: number;
  waitingCritical: number;
  failedWarning: number;
  failedCritical: number;
}

/**
 * Default thresholds for queue health
 */
export const DEFAULT_QUEUE_THRESHOLDS: QueueThresholds = {
  waitingWarning: 50,
  waitingCritical: 100,
  failedWarning: 10,
  failedCritical: 50,
};

/**
 * Get metrics for a specific queue
 *
 * @param queue - BullMQ queue instance
 * @returns Queue metrics
 */
async function getMetricsForQueue(queue: Queue): Promise<QueueMetrics> {
  const [jobCounts, isPaused] = await Promise.all([
    queue.getJobCounts(),
    queue.isPaused(),
  ]);

  return {
    name: queue.name,
    waiting: jobCounts.waiting ?? 0,
    active: jobCounts.active ?? 0,
    completed: jobCounts.completed ?? 0,
    failed: jobCounts.failed ?? 0,
    delayed: jobCounts.delayed ?? 0,
    paused: jobCounts.paused ?? 0,
    isPaused,
  };
}

/**
 * Get metrics for the run queue
 *
 * @returns Run queue metrics
 */
export async function getRunQueueMetrics(): Promise<QueueMetrics> {
  const queue = getRunQueue();
  return getMetricsForQueue(queue);
}

/**
 * Get metrics for the evaluation queue
 *
 * @returns Evaluation queue metrics
 */
export async function getEvaluationQueueMetrics(): Promise<QueueMetrics> {
  const queue = getEvaluationQueue();
  return getMetricsForQueue(queue);
}

/**
 * Get metrics for all queues
 *
 * @returns Combined metrics for all queues
 */
export async function getAllQueueMetrics(): Promise<AllQueueMetrics> {
  const [runMetrics, evalMetrics] = await Promise.all([
    getRunQueueMetrics(),
    getEvaluationQueueMetrics(),
  ]);

  const queues = [runMetrics, evalMetrics];

  const totalWaiting = queues.reduce((sum, q) => sum + q.waiting, 0);
  const totalActive = queues.reduce((sum, q) => sum + q.active, 0);
  const totalFailed = queues.reduce((sum, q) => sum + q.failed, 0);

  // Check if any queue is unhealthy
  const isHealthy = queues.every(
    (q) =>
      q.waiting < DEFAULT_QUEUE_THRESHOLDS.waitingCritical &&
      q.failed < DEFAULT_QUEUE_THRESHOLDS.failedCritical &&
      !q.isPaused
  );

  return {
    queues,
    totalWaiting,
    totalActive,
    totalFailed,
    isHealthy,
  };
}

/**
 * Check if a queue is backed up (exceeds threshold)
 *
 * @param queueName - Name of the queue to check
 * @param threshold - Optional custom threshold (default: waitingCritical)
 * @returns true if queue is backed up
 */
export async function isQueueBackedUp(
  queueName: string,
  threshold?: number
): Promise<boolean> {
  const effectiveThreshold = threshold ?? DEFAULT_QUEUE_THRESHOLDS.waitingCritical;

  let metrics: QueueMetrics;
  if (queueName === RUN_QUEUE_NAME) {
    metrics = await getRunQueueMetrics();
  } else if (queueName === EVALUATION_QUEUE_NAME) {
    metrics = await getEvaluationQueueMetrics();
  } else {
    throw new Error(`Unknown queue: ${queueName}`);
  }

  return metrics.waiting >= effectiveThreshold;
}

/**
 * Get health status for a queue
 *
 * @param queueName - Name of the queue to check
 * @param thresholds - Optional custom thresholds
 * @returns Health status: 'healthy' | 'warning' | 'critical'
 */
export async function getQueueHealthStatus(
  queueName: string,
  thresholds: QueueThresholds = DEFAULT_QUEUE_THRESHOLDS
): Promise<'healthy' | 'warning' | 'critical'> {
  let metrics: QueueMetrics;
  if (queueName === RUN_QUEUE_NAME) {
    metrics = await getRunQueueMetrics();
  } else if (queueName === EVALUATION_QUEUE_NAME) {
    metrics = await getEvaluationQueueMetrics();
  } else {
    throw new Error(`Unknown queue: ${queueName}`);
  }

  // Check critical conditions first
  if (
    metrics.waiting >= thresholds.waitingCritical ||
    metrics.failed >= thresholds.failedCritical ||
    metrics.isPaused
  ) {
    return 'critical';
  }

  // Check warning conditions
  if (
    metrics.waiting >= thresholds.waitingWarning ||
    metrics.failed >= thresholds.failedWarning
  ) {
    return 'warning';
  }

  return 'healthy';
}

/**
 * Job information for display
 */
export interface JobInfo {
  id: string;
  name: string;
  state: string;
  progress: number | object;
  attemptsMade: number;
  processedOn: number | undefined;
  finishedOn: number | undefined;
  data: Record<string, unknown>;
  failedReason?: string | undefined;
}

/**
 * List jobs in a queue with filtering
 *
 * @param queueName - Name of the queue
 * @param state - Filter by job state ('waiting' | 'active' | 'completed' | 'failed' | 'delayed')
 * @param limit - Maximum number of jobs to return
 * @param offset - Offset for pagination
 * @returns List of jobs
 */
export async function listQueueJobs(
  queueName: string,
  state: 'waiting' | 'active' | 'completed' | 'failed' | 'delayed',
  limit: number = 20,
  offset: number = 0
): Promise<JobInfo[]> {
  let queue: Queue;
  if (queueName === RUN_QUEUE_NAME) {
    queue = getRunQueue();
  } else if (queueName === EVALUATION_QUEUE_NAME) {
    queue = getEvaluationQueue();
  } else {
    throw new Error(`Unknown queue: ${queueName}`);
  }

  const jobs = await queue.getJobs([state], offset, offset + limit - 1);

  return jobs.map((job) => {
    // Normalize progress to number | object
    let normalizedProgress: number | object;
    if (typeof job.progress === 'number') {
      normalizedProgress = job.progress;
    } else if (typeof job.progress === 'object' && job.progress !== null) {
      normalizedProgress = job.progress as object;
    } else {
      normalizedProgress = 0;
    }

    return {
      id: job.id ?? 'unknown',
      name: job.name,
      state,
      progress: normalizedProgress,
      attemptsMade: job.attemptsMade,
      processedOn: job.processedOn,
      finishedOn: job.finishedOn,
      data: job.data as Record<string, unknown>,
      failedReason: job.failedReason,
    };
  });
}

/**
 * Get total job counts by state for a queue
 *
 * @param queueName - Name of the queue
 * @returns Object with counts by state
 */
export async function getQueueJobCounts(queueName: string): Promise<{
  waiting: number;
  active: number;
  completed: number;
  failed: number;
  delayed: number;
  paused: number;
}> {
  let queue: Queue;
  if (queueName === RUN_QUEUE_NAME) {
    queue = getRunQueue();
  } else if (queueName === EVALUATION_QUEUE_NAME) {
    queue = getEvaluationQueue();
  } else {
    throw new Error(`Unknown queue: ${queueName}`);
  }

  const counts = await queue.getJobCounts();
  return {
    waiting: counts.waiting ?? 0,
    active: counts.active ?? 0,
    completed: counts.completed ?? 0,
    failed: counts.failed ?? 0,
    delayed: counts.delayed ?? 0,
    paused: counts.paused ?? 0,
  };
}

/**
 * Clean old jobs from a queue
 *
 * @param queueName - Name of the queue
 * @param gracePeriodMs - Keep jobs newer than this (default: 24 hours)
 * @param limit - Max number of jobs to clean per call
 * @returns Number of jobs cleaned
 */
export async function cleanQueueJobs(
  queueName: string,
  gracePeriodMs: number = 24 * 60 * 60 * 1000,
  limit: number = 1000
): Promise<{ completed: number; failed: number }> {
  let queue: Queue;
  if (queueName === RUN_QUEUE_NAME) {
    queue = getRunQueue();
  } else if (queueName === EVALUATION_QUEUE_NAME) {
    queue = getEvaluationQueue();
  } else {
    throw new Error(`Unknown queue: ${queueName}`);
  }

  const [completedCleaned, failedCleaned] = await Promise.all([
    queue.clean(gracePeriodMs, limit, 'completed'),
    queue.clean(gracePeriodMs * 7, limit, 'failed'), // Keep failed jobs longer
  ]);

  return {
    completed: completedCleaned.length,
    failed: failedCleaned.length,
  };
}
