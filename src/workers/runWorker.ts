/**
 * Run worker
 * Processes run jobs from the BullMQ queue
 */

/* eslint-disable no-console */

import { Worker, Job } from 'bullmq';
import { eq } from 'drizzle-orm';
import { getDb } from '../db/index.js';
import { runs, projects, stories, githubInstallations, type Project, type Story } from '../db/schema/index.js';
import {
  getConnectionOptions,
  enqueueRunJob,
  type RunJobData,
  type RunJobResult,
  RUN_QUEUE_NAME,
} from '../queues/runQueue.js';
import { getNextOpenStory } from '../services/runService.js';
import {
  createRunPod,
  deletePod,
  getOrgNamespace,
  getPodLogs,
  getPodStatus,
  streamPodLogs,
  type PodInfo,
} from '../services/k8sService.js';
import {
  generatePrompt,
  storePromptInRunMetadata,
  StoryValidationError,
} from '../services/promptService.js';
import { getInstallationToken } from '../services/githubService.js';
import { config } from '../config/index.js';
import {
  addSystemLog,
  flushLogs,
  processLogChunk,
  getLastLogTimestamp,
} from '../services/runLogService.js';
import { updateStoryStatusByUuid } from '../services/storyService.js';
import { getRunLogs } from '../services/runLogService.js';
import { recordAndReportUsage } from '../services/usageService.js';
import { uploadRunArtifacts } from '../services/storageService.js';
import { enqueueEvaluationJob } from '../queues/evaluationQueue.js';
import { getProjectPmAgent } from '../services/projectAgentService.js';
import { decrementActiveRunCount } from '../services/orchestratorService.js';
import { markAgentWorking, releaseAgent } from '../services/agentCapacityService.js';
// Feature request and GitHub issue sync services used by handlePodCompletion
// when feature stories complete (imported dynamically when needed)
import { getOAuthToken } from '../services/claudeAuthService.js';
import { recordHeartbeat } from '../services/heartbeatService.js';
import { getProjectSkills } from '../services/skillService.js';
import { getProjectSecretsForPod } from '../services/projectSecretsService.js';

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
    metadata?: Record<string, unknown>;
    podName?: string;
    podNamespace?: string;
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
 * Get project details for a run
 *
 * @param projectId - Project ID
 * @returns Project or null
 */
async function getProject(projectId: string): Promise<Project | null> {
  const db = getDb();
  const result = await db
    .select()
    .from(projects)
    .where(eq(projects.id, projectId))
    .limit(1);
  return result[0] ?? null;
}

/**
 * Get the numeric GitHub installation ID from the UUID stored in projects
 * The projects table stores the UUID from github_installations.id,
 * but we need the numeric installation_id for GitHub API calls
 *
 * @param installationUuid - The UUID from project.githubInstallationId
 * @returns The numeric GitHub installation ID, or null if not found
 */
async function getNumericInstallationId(installationUuid: string): Promise<number | null> {
  const db = getDb();
  const result = await db
    .select({ installationId: githubInstallations.installationId })
    .from(githubInstallations)
    .where(eq(githubInstallations.id, installationUuid))
    .limit(1);
  return result[0]?.installationId ?? null;
}

/**
 * Get GitHub account login for a GitHub installation
 * Used to set the git author for commits to match the project owner
 */
async function getInstallationAccountLogin(installationUuid: string): Promise<string | null> {
  const db = getDb();
  const result = await db
    .select({ accountLogin: githubInstallations.accountLogin })
    .from(githubInstallations)
    .where(eq(githubInstallations.id, installationUuid))
    .limit(1);
  return result[0]?.accountLogin ?? null;
}

/**
 * Get story details by UUID
 *
 * @param storyId - Story UUID
 * @returns Story or null
 */
async function getStoryByUuid(storyId: string): Promise<Story | null> {
  const db = getDb();
  const result = await db
    .select()
    .from(stories)
    .where(eq(stories.id, storyId))
    .limit(1);
  return result[0] ?? null;
}

/**
 * Parse commit SHA from run logs
 * Looks for the [OTTO_COMMIT_RESULT] marker in the logs
 *
 * @param runId - Run ID
 * @returns Commit SHA if found, null otherwise
 */
async function parseCommitShaFromLogs(runId: string): Promise<string | null> {
  try {
    const logs = await getRunLogs(runId, { limit: 1000 });

    // Look for the commit result marker
    // Format: [OTTO_COMMIT_RESULT] SUCCESS <sha>
    for (const log of logs.logs) {
      const match = log.content.match(/\[OTTO_COMMIT_RESULT\]\s+SUCCESS\s+([a-f0-9]{40})/i);
      if (match) {
        return match[1] ?? null;
      }
    }

    return null;
  } catch (error) {
    console.warn(`[RunWorker] Failed to parse commit SHA from logs:`, error);
    return null;
  }
}

/**
 * Check if there was a git push failure in the logs
 *
 * @param runId - Run ID
 * @returns Error message if push failed, null otherwise
 */
async function checkForGitPushFailure(runId: string): Promise<string | null> {
  try {
    const logs = await getRunLogs(runId, { limit: 1000 });

    // Look for the commit result marker indicating failure
    for (const log of logs.logs) {
      if (log.content.includes('[OTTO_COMMIT_RESULT] PUSH_FAILED')) {
        return 'Git push failed';
      }
      if (log.content.includes('[OTTO_COMMIT_RESULT] COMMIT_FAILED')) {
        return 'Git commit failed';
      }
      if (log.content.includes('[OTTO_COMMIT_RESULT] NO_CHANGES')) {
        return 'No changes were committed — agent produced no work';
      }
    }

    return null;
  } catch (error) {
    console.warn(`[RunWorker] Failed to check for git push failure:`, error);
    return null;
  }
}

/**
 * Parse token usage from run logs
 * Looks for [OTTO_TOKENS] marker or estimates based on log content
 *
 * @param runId - Run ID
 * @returns Estimated tokens used (0 if unable to determine)
 */
async function parseTokensFromLogs(runId: string): Promise<number> {
  try {
    const logs = await getRunLogs(runId, { limit: 1000 });

    // Look for explicit token usage marker
    // Format: [OTTO_TOKENS] <total_tokens>
    for (const log of logs.logs) {
      const match = log.content.match(/\[OTTO_TOKENS\]\s+(\d+)/i);
      if (match) {
        return parseInt(match[1]!, 10);
      }
    }

    // Estimate based on log content length if no explicit marker
    // Rough heuristic: ~4 chars per token (typical for English text)
    let totalChars = 0;
    for (const log of logs.logs) {
      totalChars += log.content.length;
    }

    // Return estimated tokens with a minimum of 100 for any completed run
    // This ensures we always track some usage
    const estimatedTokens = Math.max(100, Math.ceil(totalChars / 4));
    return estimatedTokens;
  } catch (error) {
    console.warn(`[RunWorker] Failed to parse tokens from logs:`, error);
    // Return a minimum default for failed parsing
    return 100;
  }
}

/**
 * Parse cost from run logs
 * Looks for [OTTO_COST] marker output by the entrypoint's --output-format json parsing
 *
 * @param runId - Run ID
 * @returns Cost in USD (0 if unable to determine)
 */
async function parseCostFromLogs(runId: string): Promise<number> {
  try {
    const logs = await getRunLogs(runId, { limit: 1000 });

    // Format: [OTTO_COST] <cost_usd>
    for (const log of logs.logs) {
      const match = log.content.match(/\[OTTO_COST\]\s+([\d.]+)/i);
      if (match) {
        return parseFloat(match[1]!);
      }
    }
    return 0;
  } catch (error) {
    console.warn(`[RunWorker] Failed to parse cost from logs:`, error);
    return 0;
  }
}

/**
 * Artifact info parsed from logs
 */
interface ArtifactInfo {
  path: string;
  contentType: string;
  content: string; // Base64 encoded content
}

/**
 * Parse artifacts from run logs
 * Looks for [OTTO_ARTIFACT] markers in the logs
 * Format: [OTTO_ARTIFACT] <path> <contentType> <base64Content>
 *
 * @param runId - Run ID
 * @returns Array of artifact info
 */
async function parseArtifactsFromLogs(runId: string): Promise<ArtifactInfo[]> {
  try {
    const logs = await getRunLogs(runId, { limit: 2000 });
    const artifacts: ArtifactInfo[] = [];

    for (const log of logs.logs) {
      // Look for artifact markers
      // Format: [OTTO_ARTIFACT] <path> <contentType> <base64Content>
      const match = log.content.match(
        /\[OTTO_ARTIFACT\]\s+(\S+)\s+(\S+)\s+(\S+)/i
      );
      if (match) {
        const [, path, contentType, content] = match;
        if (path && contentType && content) {
          artifacts.push({ path, contentType, content });
        }
      }
    }

    return artifacts;
  } catch (error) {
    console.warn(`[RunWorker] Failed to parse artifacts from logs:`, error);
    return [];
  }
}

/**
 * Handle pod completion status and update run accordingly
 * Git commit/push is handled inside the pod, this function:
 * - Parses commit SHA from logs
 * - Updates run record with commitSha and status
 * - Updates story status to done on success
 * - Records usage and reports to Stripe
 * - Uploads artifacts to S3
 *
 * @param runId - Run ID
 * @param storyId - Story UUID (for updating status)
 * @param projectId - Project ID (for artifact storage)
 * @param orgId - Organization ID (for artifact storage path)
 * @param podInfo - Pod info from K8s
 * @param startTime - When the run started
 * @param agent - Agent type ('claude' | 'openai')
 */
async function handlePodCompletion(
  runId: string,
  storyId: string | null,
  projectId: string,
  orgId: string,
  podInfo: PodInfo | null,
  startTime: Date,
  agent: string
): Promise<RunJobResult> {
  const endTime = new Date();
  const durationMs = endTime.getTime() - startTime.getTime();

  if (!podInfo) {
    // Pod was deleted or doesn't exist
    await updateRunStatus(runId, 'failed', {
      completedAt: endTime,
      durationMs,
      errorMessage: 'Pod not found - may have been deleted',
    });
    // Decrement active run count on failure so orchestrator can pick up new work
    await decrementActiveRunCount(projectId);
    // Release agent assignment so it can take new work
    await releaseAgent(runId, 'failed').catch((err) => {
      console.warn(`[RunWorker] Failed to release agent for run ${runId}:`, err);
    });
    return { runId, status: 'failed', errorMessage: 'Pod not found', durationMs };
  }

  if (podInfo.status === 'succeeded') {
    // Check for git push failure (pod may succeed but git push may have failed)
    const gitError = await checkForGitPushFailure(runId);
    if (gitError) {
      console.error(`[RunWorker] Run ${runId} pod succeeded but ${gitError}`);
      await updateRunStatus(runId, 'failed', {
        completedAt: endTime,
        durationMs,
        errorMessage: gitError,
      });
      // Decrement active run count on failure so orchestrator can pick up new work
      await decrementActiveRunCount(projectId);
      // Release agent assignment so it can take new work
      await releaseAgent(runId, 'failed').catch((err) => {
        console.warn(`[RunWorker] Failed to release agent for run ${runId}:`, err);
      });
      return { runId, status: 'failed', errorMessage: gitError, durationMs };
    }

    // Parse commit SHA from logs
    const commitSha = await parseCommitShaFromLogs(runId);

    if (commitSha) {
      console.log(`[RunWorker] Run ${runId} succeeded with commit ${commitSha}`);
    } else {
      console.log(`[RunWorker] Run ${runId} succeeded (no changes committed)`);
    }

    // Update run with success status and commit SHA
    const updateFields: {
      completedAt: Date;
      durationMs: number;
      commitSha?: string;
    } = {
      completedAt: endTime,
      durationMs,
    };
    if (commitSha) {
      updateFields.commitSha = commitSha;
    }
    await updateRunStatus(runId, 'success', updateFields);

    // Keep story in_progress — PM evaluation will mark it done if approved
    // This prevents stories being marked done before the PM validates the work
    if (storyId) {
      console.log(`[RunWorker] Run ${runId} completed for story ${storyId}, awaiting PM evaluation`);
      await addSystemLog(runId, `[system] Run completed, awaiting PM evaluation`);
    }

    // Record usage after successful run
    try {
      const tokensUsed = await parseTokensFromLogs(runId);
      const costUsd = await parseCostFromLogs(runId);
      await recordAndReportUsage(runId, tokensUsed, agent);
      const costStr = costUsd > 0 ? `, cost: $${costUsd.toFixed(4)}` : '';
      console.log(`[RunWorker] Recorded usage for run ${runId}: ${tokensUsed} tokens${costStr}`);
      await addSystemLog(runId, `[system] Usage recorded: ${tokensUsed} tokens${costStr}`);
    } catch (usageError) {
      // Usage tracking failure should not fail the run
      console.warn(`[RunWorker] Failed to record usage for run ${runId}:`, usageError);
    }

    // Upload artifacts after run completion
    try {
      const artifactInfos = await parseArtifactsFromLogs(runId);
      if (artifactInfos.length > 0) {
        const filesToUpload = artifactInfos.map((info) => ({
          path: info.path,
          content: Buffer.from(info.content, 'base64'),
          contentType: info.contentType,
        }));

        const uploadedArtifacts = await uploadRunArtifacts(
          runId,
          projectId,
          orgId,
          filesToUpload
        );

        console.log(
          `[RunWorker] Uploaded ${uploadedArtifacts.length} artifacts for run ${runId}`
        );
        await addSystemLog(
          runId,
          `[system] Uploaded ${uploadedArtifacts.length} artifacts`
        );
      }
    } catch (artifactError) {
      // Artifact upload failure should not fail the run
      console.warn(
        `[RunWorker] Failed to upload artifacts for run ${runId}:`,
        artifactError
      );
    }

    // Queue PM evaluation if a PM agent is assigned to the project
    try {
      const pmAgent = await getProjectPmAgent(projectId);
      if (pmAgent) {
        await enqueueEvaluationJob({
          runId,
          projectId,
          storyId,
          pmAgentId: pmAgent.id,
        });
        console.log(`[RunWorker] Queued PM evaluation for run ${runId}`);
        await addSystemLog(runId, `[system] PM evaluation queued`);

        // Update lastValidatedAt to prevent PM Monitor from flagging as stuck
        // while the evaluation is still processing
        if (storyId) {
          try {
            const db = getDb();
            await db.update(stories)
              .set({ lastValidatedAt: new Date() })
              .where(eq(stories.id, storyId));
          } catch (tsErr) {
            console.warn(`[RunWorker] Failed to update lastValidatedAt for story ${storyId}:`, tsErr);
          }
        }
        // Note: releaseAgent() is called by the evaluation worker after PM review
      } else {
        // No PM agent — release the agent assignment directly
        await releaseAgent(runId, 'completed').catch((err) => {
          console.warn(`[RunWorker] Failed to release agent for run ${runId}:`, err);
        });
      }
    } catch (evalError) {
      // Evaluation queuing failure should not fail the run
      console.warn(`[RunWorker] Failed to queue PM evaluation for run ${runId}:`, evalError);
    }

    // Auto-progress: Queue the next open story if available
    try {
      const nextStoryId = await getNextOpenStory(projectId);
      if (nextStoryId) {
        console.log(`[RunWorker] Auto-queuing next story ${nextStoryId} for project ${projectId}`);
        await addSystemLog(runId, `[system] Auto-queuing next story`);

        // Create a new run record for the next story
        const db = getDb();
        const newRun = await db
          .insert(runs)
          .values({
            projectId,
            storyId: nextStoryId,
            agent,
            status: 'pending',
            metadata: { autoQueued: true, previousRunId: runId },
          })
          .returning();

        if (newRun[0]) {
          // Enqueue the job
          await enqueueRunJob({
            runId: newRun[0].id,
            projectId,
            storyId: nextStoryId,
            agent,
          });
          console.log(`[RunWorker] Created and queued next run ${newRun[0].id} for story ${nextStoryId}`);
        }
      } else {
        console.log(`[RunWorker] No more open stories for project ${projectId} - all done!`);
        await addSystemLog(runId, `[system] All stories completed!`);
      }
    } catch (autoProgressError) {
      // Auto-progress failure should not fail the current run
      console.warn(`[RunWorker] Failed to auto-progress to next story:`, autoProgressError);
    }

    // Build result object, only including commitSha if defined
    const result: RunJobResult = {
      runId,
      status: 'success',
      durationMs,
    };
    if (commitSha) {
      result.commitSha = commitSha;
    }

    return result;
  }

  // Pod failed - rollback is handled inside the pod
  const containerStatus = podInfo.containerStatuses?.[0];
  const errorMessage = containerStatus?.reason
    ?? `Pod failed with phase: ${podInfo.phase}`;

  await updateRunStatus(runId, 'failed', {
    completedAt: endTime,
    durationMs,
    errorMessage,
  });

  // Record partial usage even for failed runs (per acceptance criteria)
  try {
    const tokensUsed = await parseTokensFromLogs(runId);
    if (tokensUsed > 0) {
      await recordAndReportUsage(runId, tokensUsed, agent);
      console.log(`[RunWorker] Recorded partial usage for failed run ${runId}: ${tokensUsed} tokens`);
    }
  } catch (usageError) {
    // Usage tracking failure should not affect the result
    console.warn(`[RunWorker] Failed to record partial usage for run ${runId}:`, usageError);
  }

  // Decrement active run count on failure so orchestrator can pick up new work
  await decrementActiveRunCount(projectId);
  // Release agent assignment so it can take new work
  await releaseAgent(runId, 'failed').catch((err) => {
    console.warn(`[RunWorker] Failed to release agent for run ${runId}:`, err);
  });

  return { runId, status: 'failed', errorMessage, durationMs };
}

/**
 * Stream logs from a pod and store them in the database
 * Runs concurrently with pod status polling
 *
 * @param runId - Run ID for log association
 * @param podName - Pod name to stream from
 * @param namespace - K8s namespace
 * @param abortSignal - Signal to stop streaming
 */
async function streamAndStoreLogs(
  runId: string,
  podName: string,
  namespace: string,
  abortSignal: { aborted: boolean }
): Promise<void> {
  const MAX_RETRIES = 6;
  const RETRY_DELAY_MS = 5000;

  await addSystemLog(runId, `[system] Starting log stream from pod ${podName}`);

  for (let attempt = 0; attempt < MAX_RETRIES; attempt++) {
    if (abortSignal.aborted) return;

    try {
      // Check for existing logs (for log rotation/resume)
      const lastTimestamp = await getLastLogTimestamp(runId);
      const sinceSeconds = lastTimestamp
        ? Math.max(1, Math.floor((Date.now() - lastTimestamp.getTime()) / 1000))
        : undefined;

      // Stream logs from the pod
      const logOptions = sinceSeconds ? { sinceSeconds } : undefined;
      for await (const chunk of streamPodLogs(podName, namespace, logOptions)) {
        if (abortSignal.aborted) {
          return;
        }

        // Process and store the log chunk
        await processLogChunk(runId, chunk);
      }
      // Stream ended normally (pod completed)
      return;
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : 'Unknown error';
      if (attempt < MAX_RETRIES - 1 && !abortSignal.aborted) {
        console.warn(`[RunWorker] Log streaming attempt ${attempt + 1} failed for run ${runId}, retrying in ${RETRY_DELAY_MS}ms: ${errorMessage}`);
        await new Promise((resolve) => setTimeout(resolve, RETRY_DELAY_MS));
      } else {
        console.warn(`[RunWorker] Log streaming ended for run ${runId}: ${errorMessage}`);
      }
    }
  }
}

/**
 * Wait for pod completion while streaming logs
 * Combines status polling with log streaming
 *
 * @param runId - Run ID
 * @param podName - Pod name
 * @param namespace - K8s namespace
 * @param timeoutMs - Maximum time to wait
 * @param pollIntervalMs - How often to check pod status
 * @returns Final pod info
 */
async function waitForPodWithLogStreaming(
  runId: string,
  podName: string,
  namespace: string,
  timeoutMs = 30 * 60 * 1000,
  pollIntervalMs = 5000
): Promise<PodInfo | null> {
  const startTime = Date.now();
  const abortSignal = { aborted: false };

  // Start log streaming in the background
  const logStreamPromise = streamAndStoreLogs(runId, podName, namespace, abortSignal);

  try {
    // Poll for pod completion
    while (Date.now() - startTime < timeoutMs) {
      const podInfo = await getPodStatus(podName, namespace);

      if (!podInfo) {
        // Pod not found - stop streaming and return null
        abortSignal.aborted = true;
        await addSystemLog(runId, `[system] Pod ${podName} not found`);
        break;
      }

      // Check if pod is in a terminal state
      if (podInfo.status === 'succeeded' || podInfo.status === 'failed') {
        // Stop streaming
        abortSignal.aborted = true;

        // Wait a bit for final logs to come through
        await new Promise((resolve) => setTimeout(resolve, 2000));

        // Flush any remaining logs
        await flushLogs(runId);

        // Fallback: fetch ALL pod logs in case streaming missed them
        // This handles the case where streaming never connected (HTTP 400 early on)
        try {
          const existingLogs = await getRunLogs(runId, { type: 'stdout', limit: 1 });
          if (existingLogs.total === 0) {
            console.log(`[RunWorker] No streamed logs found for run ${runId}, fetching full pod logs as fallback`);
            await addSystemLog(runId, `[system] Fetching pod logs (streaming missed them)`);
            const logStream = await getPodLogs(podName, namespace);
            if (logStream) {
              const chunks: string[] = [];
              for await (const chunk of logStream) {
                chunks.push(chunk.toString());
              }
              const fullLog = chunks.join('');
              if (fullLog.length > 0) {
                await processLogChunk(runId, fullLog);
                await flushLogs(runId);
                console.log(`[RunWorker] Fallback log fetch captured ${fullLog.length} bytes for run ${runId}`);
              }
            }
          }
        } catch (fallbackErr) {
          console.warn(`[RunWorker] Fallback log fetch failed for run ${runId}:`, fallbackErr);
        }

        // Add completion system log
        const statusMsg = podInfo.status === 'succeeded' ? 'completed successfully' : 'failed';
        await addSystemLog(runId, `[system] Pod ${podName} ${statusMsg}`);

        return podInfo;
      }

      // Update heartbeat so health monitor knows the run is still active
      // (Claude --print mode produces no output while processing)
      await recordHeartbeat(runId).catch(() => {});

      // Wait before polling again
      await new Promise((resolve) => setTimeout(resolve, pollIntervalMs));
    }

    // Timeout reached - stop streaming
    abortSignal.aborted = true;
    await addSystemLog(runId, `[system] Pod execution timed out after ${timeoutMs}ms`);
    await flushLogs(runId);

    return await getPodStatus(podName, namespace);
  } finally {
    // Ensure log streaming stops
    abortSignal.aborted = true;

    // Wait for log streaming to complete (with timeout)
    await Promise.race([
      logStreamPromise.catch(() => {}),
      new Promise((resolve) => setTimeout(resolve, 5000)),
    ]);

    // Final flush to ensure all buffered logs are saved
    await flushLogs(runId);
  }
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

  // Guard: check if this run is already completed/failed (stale retry after server restart)
  const db = getDb();
  const [currentRun] = await db.select({ status: runs.status }).from(runs).where(eq(runs.id, runId)).limit(1);
  if (currentRun && (currentRun.status === 'success' || currentRun.status === 'failed' || currentRun.status === 'cancelled')) {
    console.log(`[RunWorker] Skipping run ${runId} — already ${currentRun.status}`);
    return { runId, status: currentRun.status as 'success' | 'failed' };
  }

  // Update run status to 'running' and set startedAt
  const startTime = new Date();
  await updateRunStatus(runId, 'running', { startedAt: startTime });

  // Transition agent assignment from 'assigned' to 'working'
  await markAgentWorking(runId).catch((err) => {
    console.warn(`[RunWorker] Failed to mark agent working for run ${runId}:`, err);
  });

  // Update story status to 'in_progress' when run starts
  // But don't regress a story that's already done (prevents race with duplicate runs)
  if (storyId) {
    try {
      const db = getDb();
      const [currentStory] = await db.select({ status: stories.status, validationFailures: stories.validationFailures }).from(stories).where(eq(stories.id, storyId)).limit(1);
      if (currentStory?.status === 'done') {
        console.log(`[RunWorker] Story ${storyId} is already done, skipping run ${runId}`);
        await updateRunStatus(runId, 'failed', { errorMessage: 'Story already completed' });
        return { runId, status: 'failed' as const };
      }
      if (currentStory?.status === 'blocked') {
        console.log(`[RunWorker] Story ${storyId} is blocked, skipping run ${runId}`);
        await updateRunStatus(runId, 'failed', { errorMessage: 'Story is blocked — requires manual intervention' });
        return { runId, status: 'failed' as const };
      }
      await updateStoryStatusByUuid(storyId, 'in_progress');
      console.log(`[RunWorker] Story ${storyId} marked as in_progress`);
    } catch (error) {
      console.warn(`[RunWorker] Failed to update story status to in_progress:`, error);
    }
  }

  // Update progress: job picked up
  await job.updateProgress(10);

  let podName: string | undefined;
  let namespace: string | undefined;

  try {
    // Get project details to get orgId and repo info
    const project = await getProject(projectId);
    if (!project) {
      throw new Error('Project not found');
    }

    // Update progress: setting up execution environment
    await job.updateProgress(20);

    // Log job info (for debugging/monitoring)
    console.log(`[RunWorker] Processing run ${runId}`, {
      projectId,
      storyId,
      agent,
      attemptNumber: job.attemptsMade + 1,
    });

    // Get the namespace for cleanup in case of failure
    namespace = getOrgNamespace(project.orgId);

    // Get story details if we have a storyId
    let story: Story | null = null;
    if (storyId) {
      story = await getStoryByUuid(storyId);
    }

    // Generate prompt using promptService
    let prompt: string;
    let storyTitle: string = '';
    try {
      const generatedPrompt = await generatePrompt({
        runId,
        projectId,
        storyId: storyId ?? null,
        orgId: project.orgId,
        repoRoot: '/workspace/repo',
        iteration: 1,
        noCommit: false,
      });

      prompt = generatedPrompt.prompt;
      storyTitle = generatedPrompt.metadata.storyTitle ?? story?.title ?? '';

      // Store the generated prompt in run metadata
      await storePromptInRunMetadata(runId, generatedPrompt);

      console.log(`[RunWorker] Generated prompt for run ${runId}`, {
        storyId: generatedPrompt.metadata.storyId,
        storyTitle: generatedPrompt.metadata.storyTitle,
      });
    } catch (error) {
      if (error instanceof StoryValidationError) {
        // Story validation error - fail the run immediately
        throw new Error(`Prompt generation failed: ${error.message}`);
      }
      throw error;
    }

    // Get GitHub installation token for repo authentication
    let repoUrl = project.githubRepoUrl ?? '';
    if (project.githubInstallationId && repoUrl) {
      try {
        // project.githubInstallationId is a UUID that references github_installations.id
        // We need to look up the numeric installation_id for GitHub API calls
        const numericInstallationId = await getNumericInstallationId(project.githubInstallationId);
        if (numericInstallationId) {
          const token = await getInstallationToken(numericInstallationId);
          // Insert token into repo URL for authentication
          // https://github.com/user/repo.git -> https://x-access-token:TOKEN@github.com/user/repo.git
          repoUrl = repoUrl.replace('https://github.com/', `https://x-access-token:${token}@github.com/`);
          console.log(`[RunWorker] Using GitHub App token for repo authentication (installation: ${numericInstallationId})`);
        } else {
          console.warn(`[RunWorker] GitHub installation ${project.githubInstallationId} not found in database`);
        }
      } catch (error) {
        console.warn(`[RunWorker] Failed to get GitHub installation token, trying without auth:`, error);
        // Continue without token - will fail if repo is private
      }
    }

    // Build environment variables for the pod
    const podEnvVars: Record<string, string> = {};

    // Pass OpenAI API key for OpenAI agent
    // Note: Claude Code CLI uses OAuth authentication, not API keys
    if ((agent === 'openai' || agent === 'codex') && config.openaiApiKey) {
      podEnvVars['OPENAI_API_KEY'] = config.openaiApiKey;
    }

    // Claude agent uses Claude Code SDK with OAuth token for authentication
    if (agent === 'claude') {
      const oauthToken = await getOAuthToken(project.orgId);
      if (oauthToken) {
        podEnvVars['CLAUDE_CODE_OAUTH_TOKEN'] = oauthToken;
        console.log(`[RunWorker] Using Claude Code SDK with OAuth token`);
      } else {
        console.log(`[RunWorker] Using Claude Code SDK (credentials from ~/.claude/credentials.json)`);
      }
    }

    // Set git author from the GitHub account that connected the project
    if (project.githubInstallationId) {
      const accountLogin = await getInstallationAccountLogin(project.githubInstallationId);
      if (accountLogin) {
        podEnvVars['GIT_AUTHOR_NAME'] = accountLogin;
        podEnvVars['GIT_AUTHOR_EMAIL'] = `${accountLogin}@users.noreply.github.com`;
        console.log(`[RunWorker] Git author set to ${accountLogin}`);
      }
    }

    // Inject project secrets as environment variables into the pod
    try {
      const projectSecretsMap = await getProjectSecretsForPod(projectId);
      const secretCount = Object.keys(projectSecretsMap).length;
      if (secretCount > 0) {
        Object.assign(podEnvVars, projectSecretsMap);
        console.log(`[RunWorker] Injected ${secretCount} project secrets into pod env vars`);
      }
    } catch (error) {
      console.warn('[RunWorker] Failed to load project secrets:', error);
    }

    // Load project-specific skills to inject into the pod
    try {
      const projectSkills = await getProjectSkills(projectId);
      if (projectSkills.length > 0) {
        podEnvVars['SKILLS_JSON'] = JSON.stringify(
          projectSkills.map((s) => ({ name: s.name, content: s.content }))
        );
        console.log(`[RunWorker] Loaded ${projectSkills.length} project skills for injection`);
      }
    } catch (error) {
      console.warn('[RunWorker] Failed to load project skills:', error);
    }

    podName = await createRunPod({
      runId,
      orgId: project.orgId,
      projectId,
      storyId: storyId ?? null,
      storyTitle,
      agent,
      repoUrl,
      branch: project.defaultBranch ?? 'main',
      prompt,
      envVars: podEnvVars,
    });

    // Store pod name in both dedicated columns and metadata
    await updateRunStatus(runId, 'running', {
      podName,
      podNamespace: namespace,
      metadata: { podName, namespace },
    });

    // Update progress: pod created
    await job.updateProgress(30);

    console.log(`[RunWorker] Created pod ${podName} for run ${runId}`);

    // Add system log for pod creation
    await addSystemLog(runId, `[system] Created pod ${podName} in namespace ${namespace}`);

    // Wait for pod to complete while streaming logs
    // This streams logs to the database in near real-time
    const podInfo = await waitForPodWithLogStreaming(
      runId,
      podName,
      namespace,
      45 * 60 * 1000, // 45 minute timeout
      5000 // Poll every 5 seconds
    );

    // Update progress based on pod status
    await job.updateProgress(90);

    // Handle completion and update run status
    const result = await handlePodCompletion(
      runId,
      storyId ?? null,
      projectId,
      project.orgId,
      podInfo,
      startTime,
      agent
    );

    // Clean up pod after completion
    if (podName && namespace) {
      try {
        await deletePod(podName, namespace);
        console.log(`[RunWorker] Cleaned up pod ${podName}`);
      } catch (cleanupError) {
        console.warn(`[RunWorker] Failed to clean up pod ${podName}:`, cleanupError);
      }
    }

    await job.updateProgress(100);

    return result;
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : 'Unknown error';

    console.error(`[RunWorker] Error processing run ${runId}:`, errorMessage);

    // Flush any remaining logs before cleanup
    await flushLogs(runId);

    // Add error to logs
    await addSystemLog(runId, `[system] Run failed: ${errorMessage}`);
    await flushLogs(runId);

    // Clean up pod on error
    if (podName && namespace) {
      try {
        await deletePod(podName, namespace);
        console.log(`[RunWorker] Cleaned up pod ${podName} after error`);
      } catch (cleanupError) {
        console.warn(`[RunWorker] Failed to clean up pod ${podName}:`, cleanupError);
      }
    }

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

    // Decrement active run count on failure so orchestrator can pick up new work
    await decrementActiveRunCount(projectId);
    // Release agent assignment so it can take new work
    await releaseAgent(runId, 'failed').catch((err) => {
      console.warn(`[RunWorker] Failed to release agent for run ${runId}:`, err);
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

    // Update run record in DB and clean up K8s pod when BullMQ job fails (e.g., stalled jobs)
    if (job?.id) {
      const runId = job.id;
      void (async () => {
        try {
          await updateRunStatus(runId, 'failed', {
            errorMessage: `Job failed: ${error.message}`,
          });
          const projectId = job.data?.projectId;
          if (projectId) {
            await decrementActiveRunCount(projectId);
            // Clean up orphan K8s pod
            const project = await getProject(projectId);
            if (project) {
              const ns = getOrgNamespace(project.orgId);
              const podName = `run-${runId}`;
              await deletePod(podName, ns).catch(() => {});
              console.log(`[RunWorker] Cleaned up pod ${podName} for failed run`);
            }
          }
        } catch (err) {
          console.warn(`[RunWorker] Could not update failed run ${runId} in DB:`, err);
        }
      })();
    }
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
