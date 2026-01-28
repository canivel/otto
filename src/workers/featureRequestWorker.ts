/**
 * Feature Request Worker
 * Processes feature requests by generating mini-PRDs and creating stories
 */

import { Worker, Job } from 'bullmq';
import { eq } from 'drizzle-orm';
import { getDb } from '../db/index.js';
import { featureRequests, systemHealthEvents } from '../db/schema/index.js';
import {
  FEATURE_REQUEST_QUEUE_NAME,
  type FeatureRequestJobData,
  type FeatureRequestJobResult,
  getConnectionOptions,
} from '../queues/featureRequestQueue.js';
import {
  getFeatureRequestById,
  updateFeatureRequestStatus,
  linkMiniPrd,
  type AuditContext,
} from '../services/featureRequestService.js';
import {
  generateMiniPrd,
  getProjectContext,
} from '../services/miniPrdService.js';
import {
  addCommentToIssue,
} from '../services/githubIssueSyncService.js';
import logger from '../utils/logger.js';

// Worker instance
let worker: Worker<FeatureRequestJobData, FeatureRequestJobResult> | null = null;

/**
 * Process a feature request job
 */
async function processFeatureRequestJob(
  job: Job<FeatureRequestJobData, FeatureRequestJobResult>
): Promise<FeatureRequestJobResult> {
  const { featureRequestId, projectId, orgId, userId } = job.data;
  const db = getDb();

  logger.info('Processing feature request', { featureRequestId, projectId });

  const context: AuditContext = {
    userId,
    orgId,
  };

  try {
    // Get feature request
    const featureRequest = await getFeatureRequestById(featureRequestId);
    if (!featureRequest) {
      throw new Error('Feature request not found');
    }

    // Update status to processing
    await updateFeatureRequestStatus(featureRequestId, 'processing', context);
    await job.updateProgress(10);

    // Get project context
    const projectContext = await getProjectContext(projectId);
    if (!projectContext) {
      throw new Error('Project not found');
    }

    await job.updateProgress(20);

    // Generate mini-PRD
    logger.info('Generating mini-PRD', { featureRequestId });
    const result = await generateMiniPrd({
      featureRequest,
      projectContext,
      onLog: (message, type) => {
        logger.info('Mini-PRD generation', { message, type, featureRequestId });
      },
    });

    await job.updateProgress(70);

    // Link mini-PRD to feature request
    await linkMiniPrd(featureRequestId, result.prd.id, context);

    // Update status to stories_created
    await updateFeatureRequestStatus(featureRequestId, 'stories_created', context);

    await job.updateProgress(90);

    // If from GitHub, add comment to issue
    if (featureRequest.source === 'github_issue' && featureRequest.githubIssueNumber) {
      const storyList = result.stories.map(s => `- ${s.storyId}: ${s.title}`).join('\n');
      const comment = `## Otto Agent - Feature Request Processed\n\nThis feature request has been converted into ${result.stories.length} development stories:\n\n${storyList}\n\nWork will begin automatically based on project orchestration settings.`;
      await addCommentToIssue(featureRequestId, orgId, comment);
    }

    // Record health event
    await db.insert(systemHealthEvents).values({
      eventType: 'feature_request_completed',
      projectId,
      details: {
        source: 'feature_request_worker',
        message: `Feature request processed: ${result.stories.length} stories created`,
        featureRequestId,
        prdId: result.prd.id,
        storiesCreated: result.stories.length,
      },
    });

    await job.updateProgress(100);

    logger.info('Feature request processed successfully', {
      featureRequestId,
      storiesCreated: result.stories.length,
    });

    return {
      featureRequestId,
      status: 'success',
      prdId: result.prd.id,
      storiesCreated: result.stories.length,
    };
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : 'Unknown error';

    logger.error('Feature request processing failed', {
      featureRequestId,
      error: errorMessage,
    });

    // Update status back to pending on failure (for retry)
    try {
      await db
        .update(featureRequests)
        .set({
          status: 'pending',
          updatedAt: new Date(),
        })
        .where(eq(featureRequests.id, featureRequestId));
    } catch (updateError) {
      logger.error('Failed to reset feature request status', {
        featureRequestId,
        error: updateError instanceof Error ? updateError.message : 'Unknown',
      });
    }

    // Record health event for failure
    await db.insert(systemHealthEvents).values({
      eventType: 'feature_request_failed',
      projectId,
      details: {
        source: 'feature_request_worker',
        message: `Feature request processing failed: ${errorMessage}`,
        featureRequestId,
        error: errorMessage,
      },
    });

    return {
      featureRequestId,
      status: 'failed',
      errorMessage,
    };
  }
}

/**
 * Create and start the feature request worker
 */
export function createFeatureRequestWorker(): Worker<FeatureRequestJobData, FeatureRequestJobResult> {
  if (worker) {
    return worker;
  }

  worker = new Worker<FeatureRequestJobData, FeatureRequestJobResult>(
    FEATURE_REQUEST_QUEUE_NAME,
    processFeatureRequestJob,
    {
      connection: getConnectionOptions(),
      concurrency: 2, // Process 2 feature requests at a time
    }
  );

  worker.on('completed', (job) => {
    logger.info('Feature request job completed', {
      jobId: job.id,
      featureRequestId: job.data.featureRequestId,
    });
  });

  worker.on('failed', (job, error) => {
    logger.error('Feature request job failed', {
      jobId: job?.id,
      featureRequestId: job?.data?.featureRequestId,
      error: error.message,
    });
  });

  logger.info('Feature request worker started');

  return worker;
}

/**
 * Stop the feature request worker
 */
export async function stopFeatureRequestWorker(): Promise<void> {
  if (worker) {
    await worker.close();
    worker = null;
    logger.info('Feature request worker stopped');
  }
}
