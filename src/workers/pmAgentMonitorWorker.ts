/**
 * PM Agent Monitor Worker
 * Runs continuously to monitor project health and perform remediation
 * Each project gets periodic health checks from a single "always-on" PM agent
 */

import { Worker, Job, Queue } from 'bullmq';
import { config } from '../config/index.js';
import {
  runGlobalPmMonitor,
  runPmAgentMonitor,
  DEFAULT_PM_MONITOR_CONFIG,
  type PmMonitorConfig,
  type MonitorResult,
} from '../services/pmAgentMonitorService.js';
import logger from '../utils/logger.js';

/**
 * Queue name for PM Agent monitoring
 */
export const PM_MONITOR_QUEUE_NAME = 'pm-agent-monitor';

/**
 * Job data for PM monitoring
 */
export interface PmMonitorJobData {
  type: 'global' | 'project';
  projectId?: string;
  config?: Partial<PmMonitorConfig>;
}

/**
 * Job result after monitoring
 */
export interface PmMonitorJobResult {
  success: boolean;
  projectsChecked: number;
  issuesFound: number;
  remediationActions: number;
  errors: string[];
}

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
let pmMonitorQueue: Queue<PmMonitorJobData, PmMonitorJobResult> | null = null;
let worker: Worker<PmMonitorJobData, PmMonitorJobResult> | null = null;
let schedulerInterval: NodeJS.Timeout | null = null;

/**
 * Get or create the PM monitor queue
 */
export function getPmMonitorQueue(): Queue<PmMonitorJobData, PmMonitorJobResult> {
  if (!pmMonitorQueue) {
    pmMonitorQueue = new Queue<PmMonitorJobData, PmMonitorJobResult>(PM_MONITOR_QUEUE_NAME, {
      connection: getConnectionOptions(),
      defaultJobOptions: {
        attempts: 1, // Don't retry monitor jobs
        removeOnComplete: {
          age: 3600, // Keep for 1 hour
          count: 100,
        },
        removeOnFail: {
          age: 24 * 3600,
        },
      },
    });
  }
  return pmMonitorQueue;
}

/**
 * Process a PM monitor job
 */
async function processPmMonitorJob(
  job: Job<PmMonitorJobData, PmMonitorJobResult>
): Promise<PmMonitorJobResult> {
  const { type, projectId, config: jobConfig } = job.data;
  const monitorConfig = { ...DEFAULT_PM_MONITOR_CONFIG, ...jobConfig };

  logger.info('Running PM Agent monitor', { type, projectId });

  try {
    let results: MonitorResult[];

    if (type === 'project' && projectId) {
      // Single project monitoring
      const result = await runPmAgentMonitor(projectId, monitorConfig);
      results = [result];
    } else {
      // Global monitoring (all active projects)
      results = await runGlobalPmMonitor(monitorConfig);
    }

    // Aggregate results
    const totalIssues = results.reduce(
      (sum, r) => sum + r.healthCheck.issues.length,
      0
    );
    const totalRemediations = results.reduce(
      (sum, r) => sum + r.remediationActions.length,
      0
    );

    logger.info('PM Agent monitor completed', {
      projectsChecked: results.length,
      issuesFound: totalIssues,
      remediationActions: totalRemediations,
    });

    return {
      success: true,
      projectsChecked: results.length,
      issuesFound: totalIssues,
      remediationActions: totalRemediations,
      errors: [],
    };
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : 'Unknown error';
    logger.error('PM Agent monitor failed', { error: errorMessage });

    return {
      success: false,
      projectsChecked: 0,
      issuesFound: 0,
      remediationActions: 0,
      errors: [errorMessage],
    };
  }
}

/**
 * Create and start the PM monitor worker
 */
export function createPmMonitorWorker(): Worker<PmMonitorJobData, PmMonitorJobResult> {
  if (worker) {
    return worker;
  }

  worker = new Worker<PmMonitorJobData, PmMonitorJobResult>(
    PM_MONITOR_QUEUE_NAME,
    processPmMonitorJob,
    {
      connection: getConnectionOptions(),
      concurrency: 1, // Only one monitor job at a time
    }
  );

  worker.on('completed', (job) => {
    logger.debug('PM monitor job completed', { jobId: job.id });
  });

  worker.on('failed', (job, error) => {
    logger.error('PM monitor job failed', {
      jobId: job?.id,
      error: error.message,
    });
  });

  logger.info('PM Agent monitor worker started');

  return worker;
}

/**
 * Start the periodic PM monitor scheduler
 * Runs global monitoring every minute (or configured interval)
 */
export function startPmMonitorScheduler(intervalMs: number = 60000): void {
  if (schedulerInterval) {
    return; // Already running
  }

  const queue = getPmMonitorQueue();

  // Run immediately on start
  void queue.add('global-monitor', {
    type: 'global',
  });

  // Schedule periodic runs
  schedulerInterval = setInterval(() => {
    void queue.add('global-monitor', {
      type: 'global',
    });
  }, intervalMs);

  logger.info('PM Agent monitor scheduler started', { intervalMs });
}

/**
 * Stop the PM monitor scheduler
 */
export function stopPmMonitorScheduler(): void {
  if (schedulerInterval) {
    clearInterval(schedulerInterval);
    schedulerInterval = null;
    logger.info('PM Agent monitor scheduler stopped');
  }
}

/**
 * Stop the PM monitor worker
 */
export async function stopPmMonitorWorker(): Promise<void> {
  stopPmMonitorScheduler();

  if (worker) {
    await worker.close();
    worker = null;
    logger.info('PM Agent monitor worker stopped');
  }

  if (pmMonitorQueue) {
    await pmMonitorQueue.close();
    pmMonitorQueue = null;
  }
}

/**
 * Trigger an immediate health check for a specific project
 */
export async function triggerProjectHealthCheck(projectId: string): Promise<string> {
  const queue = getPmMonitorQueue();
  const job = await queue.add(`project-${projectId}`, {
    type: 'project',
    projectId,
  });
  return job.id ?? projectId;
}
