/**
 * Evaluation worker
 * Processes evaluation jobs from the BullMQ queue
 * Uses PM agent to evaluate completed runs
 */

/* eslint-disable no-console */

import { Worker, Job } from 'bullmq';
import { spawn } from 'child_process';
import { eq } from 'drizzle-orm';
import { getDb } from '../db/index.js';
import { runs, stories, projects, type Run, type Story, type Project } from '../db/schema/index.js';
import {
  getEvaluationConnectionOptions,
  type EvaluationJobData,
  type EvaluationJobResult,
  EVALUATION_QUEUE_NAME,
} from '../queues/evaluationQueue.js';
import {
  createEvaluation,
  buildEvaluationPrompt,
  parseEvaluationResponse,
  type CreateEvaluationData,
} from '../services/agentEvaluationService.js';
import { getAgentById } from '../services/agentService.js';
import { buildAgentSystemPrompt } from '../services/agentContextService.js';
import { getRunLogs } from '../services/runLogService.js';
import {
  reopenStoryWithFeedback,
  blockStory,
  hasExceededValidationLimit,
  approveStory,
} from '../services/pmValidationService.js';
import { decrementActiveRunCount } from '../services/orchestratorService.js';
import { releaseAgent } from '../services/agentCapacityService.js';
import {
  verifyApiConnectivity,
  formatConnectivityForPrompt,
  storyNeedsConnectivityCheck,
  type ConnectivityVerification,
} from '../services/apiConnectivityService.js';

/**
 * Maximum number of re-run attempts for a story
 */
const MAX_RERUN_ATTEMPTS = 3;

/**
 * Worker instance singleton
 */
let evaluationWorker: Worker<EvaluationJobData, EvaluationJobResult> | null = null;

/**
 * Get run details by ID
 */
async function getRunById(runId: string): Promise<Run | null> {
  const db = getDb();
  const result = await db
    .select()
    .from(runs)
    .where(eq(runs.id, runId))
    .limit(1);
  return result[0] ?? null;
}

/**
 * Get story details by ID
 */
async function getStoryById(storyId: string): Promise<Story | null> {
  const db = getDb();
  const result = await db
    .select()
    .from(stories)
    .where(eq(stories.id, storyId))
    .limit(1);
  return result[0] ?? null;
}

/**
 * Get project details by ID
 */
async function getProjectById(projectId: string): Promise<Project | null> {
  const db = getDb();
  const result = await db
    .select()
    .from(projects)
    .where(eq(projects.id, projectId))
    .limit(1);
  return result[0] ?? null;
}

/**
 * Get run logs as a formatted string
 */
async function getFormattedRunLogs(runId: string): Promise<string> {
  try {
    const result = await getRunLogs(runId, { limit: 500 });
    return result.logs
      .map((log) => `[${log.timestamp.toISOString()}] ${log.content}`)
      .join('\n');
  } catch (error) {
    console.warn(`[EvaluationWorker] Failed to get run logs: ${error}`);
    return 'Unable to retrieve run logs';
  }
}

/**
 * Run evaluation using Claude CLI
 */
async function runEvaluationWithClaude(
  systemPrompt: string,
  evaluationPrompt: string
): Promise<string> {
  return new Promise((resolve, reject) => {
    let stdout = '';
    let stderr = '';

    // Combine system prompt and evaluation prompt
    const fullPrompt = `${systemPrompt}\n\n---\n\n${evaluationPrompt}`;

    const child = spawn('claude', ['--print'], {
      stdio: ['pipe', 'pipe', 'pipe'],
      shell: true,
      env: {
        ...process.env,
        NO_COLOR: '1',
        FORCE_COLOR: '0',
      },
    });

    // Write prompt to stdin and close it
    if (child.stdin) {
      child.stdin.write(fullPrompt);
      child.stdin.end();
    }

    child.stdout?.on('data', (data: Buffer) => {
      stdout += data.toString();
    });

    child.stderr?.on('data', (data: Buffer) => {
      stderr += data.toString();
    });

    child.on('error', (error) => {
      reject(new Error(`Claude CLI error: ${error.message}`));
    });

    child.on('close', (code) => {
      if (code !== 0) {
        reject(new Error(`Claude CLI exited with code ${code}: ${stderr}`));
      } else {
        resolve(stdout.trim());
      }
    });

    // Timeout after 5 minutes
    setTimeout(() => {
      child.kill();
      reject(new Error('Evaluation timed out after 5 minutes'));
    }, 5 * 60 * 1000);
  });
}

/**
 * Process an evaluation job
 */
async function processEvaluationJob(
  job: Job<EvaluationJobData, EvaluationJobResult>
): Promise<EvaluationJobResult> {
  const { runId, projectId, storyId, pmAgentId } = job.data;

  console.log(`[EvaluationWorker] Processing evaluation for run ${runId}`);

  try {
    // Get run details
    const run = await getRunById(runId);
    if (!run) {
      throw new Error(`Run ${runId} not found`);
    }

    // Get project to get orgId
    const project = await getProjectById(projectId);
    if (!project) {
      throw new Error(`Project ${projectId} not found`);
    }

    // Get PM agent
    const pmAgent = await getAgentById(pmAgentId);
    if (!pmAgent) {
      throw new Error(`PM agent ${pmAgentId} not found`);
    }

    await job.updateProgress(10);

    // Get story if available
    let story: Story | null = null;
    if (storyId) {
      story = await getStoryById(storyId);
    }

    // If no story, create a minimal one for evaluation
    if (!story) {
      story = {
        id: 'no-story',
        prdId: 'no-prd',
        storyId: 'N/A',
        title: 'Ad-hoc Run',
        description: 'Run without associated story',
        acceptanceCriteria: [],
        status: 'open',
        createdAt: new Date(),
        dependsOn: [],
        completedAt: null,
        priority: 50,
        pmFeedback: null,
        validationFailures: 0,
        lastValidatedAt: null,
        featureRequestId: null,
      };
    }

    await job.updateProgress(20);

    // Get run logs
    const runLogs = await getFormattedRunLogs(runId);

    await job.updateProgress(30);

    // Verify API connectivity for stories with external dependencies
    let connectivityVerification: ConnectivityVerification | null = null;
    let connectivitySection = '';

    if (storyNeedsConnectivityCheck(story)) {
      console.log(`[EvaluationWorker] Running API connectivity check for story ${storyId}`);
      try {
        connectivityVerification = await verifyApiConnectivity(projectId, story);
        connectivitySection = formatConnectivityForPrompt(connectivityVerification);
        console.log(`[EvaluationWorker] Connectivity check complete: ${connectivityVerification.summary}`);
      } catch (err) {
        console.warn('[EvaluationWorker] API connectivity check failed:', err);
        connectivitySection = 'API connectivity verification failed - could not test external services.';
      }
    }

    await job.updateProgress(35);

    // Build PM agent system prompt with org context
    const systemPrompt = await buildAgentSystemPrompt(pmAgent, project.orgId);

    // Build evaluation prompt with connectivity results
    let evaluationPrompt = buildEvaluationPrompt(story, run, runLogs);

    // Append connectivity verification results if available
    if (connectivitySection) {
      evaluationPrompt = `${evaluationPrompt}\n\n${connectivitySection}`;
    }

    await job.updateProgress(40);

    // Run evaluation with Claude
    console.log(`[EvaluationWorker] Calling Claude for evaluation of run ${runId}`);
    const evaluationResponse = await runEvaluationWithClaude(systemPrompt, evaluationPrompt);

    await job.updateProgress(70);

    // Parse the response
    const parsedEvaluation = parseEvaluationResponse(evaluationResponse);
    if (!parsedEvaluation || !parsedEvaluation.outcome) {
      throw new Error('Failed to parse evaluation response from Claude');
    }

    await job.updateProgress(80);

    // Create evaluation record
    const evaluationData: CreateEvaluationData = {
      evaluatorAgentId: pmAgentId,
      runId,
      storyId: storyId ?? undefined,
      outcome: parsedEvaluation.outcome,
      overallScore: parsedEvaluation.overallScore,
      scores: parsedEvaluation.scores,
      summary: parsedEvaluation.summary,
      strengths: parsedEvaluation.strengths,
      improvements: parsedEvaluation.improvements,
      recommendations: parsedEvaluation.recommendations,
      rawResponse: { response: evaluationResponse },
    };

    const evaluation = await createEvaluation(evaluationData, {
      userId: null,
      orgId: project.orgId,
    });

    console.log(
      `[EvaluationWorker] Created evaluation ${evaluation.id} for run ${runId}: ${evaluation.outcome}`
    );

    await job.updateProgress(90);

    // Handle re-run logic for rejected/needs_revision outcomes
    let triggeredRerun = false;
    let rerunId: string | undefined;
    let storyReopened = false;

    // Mark story as done when PM approves
    if (storyId && evaluation.outcome === 'approved') {
      await approveStory(storyId);
      console.log(`[EvaluationWorker] Story ${storyId} approved and marked as done`);
    }

    if (
      storyId &&
      (evaluation.outcome === 'rejected' || evaluation.outcome === 'needs_revision')
    ) {
      // Check if story has exceeded validation limit (should be blocked)
      const shouldBlock = await hasExceededValidationLimit(storyId, MAX_RERUN_ATTEMPTS);

      if (shouldBlock) {
        // Block the story - requires human intervention
        await blockStory(
          storyId,
          `Exceeded max validation attempts (${MAX_RERUN_ATTEMPTS}). Outcome: ${evaluation.outcome}`
        );
        console.log(
          `[EvaluationWorker] Story ${storyId} blocked after ${MAX_RERUN_ATTEMPTS} failed attempts`
        );
      } else {
        // Reopen the story with PM feedback for the orchestrator to pick up
        const bugList = evaluation.improvements ?? [];
        const recommendations = evaluation.recommendations ?? [];

        await reopenStoryWithFeedback(storyId, bugList, recommendations);
        storyReopened = true;

        console.log(
          `[EvaluationWorker] Story ${storyId} reopened with ${bugList.length} bugs, ${recommendations.length} recommendations`
        );

        // Note: We no longer create re-runs directly here.
        // The orchestrator will pick up the reopened story automatically.
        // This is the key change for autonomous operation!
      }
    }

    // Update orchestration state - decrement active run count
    try {
      await decrementActiveRunCount(run.projectId);
    } catch (err) {
      console.warn('[EvaluationWorker] Could not decrement active run count:', err);
    }

    // Release the agent from their assignment
    try {
      await releaseAgent(runId, evaluation.outcome === 'approved' ? 'completed' : 'failed');
    } catch (err) {
      console.warn('[EvaluationWorker] Could not release agent:', err);
    }

    await job.updateProgress(100);

    return {
      runId,
      evaluationId: evaluation.id,
      outcome: evaluation.outcome,
      overallScore: evaluation.overallScore,
      triggeredRerun,
      rerunId,
      storyReopened,
    };
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : 'Unknown error';
    console.error(`[EvaluationWorker] Error evaluating run ${runId}: ${errorMessage}`);
    throw error;
  }
}

/**
 * Create and start the evaluation worker
 *
 * @param concurrency - Number of concurrent jobs to process (default: 3)
 * @returns The worker instance
 */
export function createEvaluationWorker(
  concurrency = 3
): Worker<EvaluationJobData, EvaluationJobResult> {
  if (evaluationWorker) {
    return evaluationWorker;
  }

  evaluationWorker = new Worker<EvaluationJobData, EvaluationJobResult>(
    EVALUATION_QUEUE_NAME,
    processEvaluationJob,
    {
      connection: getEvaluationConnectionOptions(),
      concurrency,
      limiter: {
        max: 5,
        duration: 1000, // Max 5 jobs per second
      },
    }
  );

  // Set up event handlers
  evaluationWorker.on('completed', (job, result) => {
    console.log(`[EvaluationWorker] Job ${job.id} completed`, {
      runId: result.runId,
      evaluationId: result.evaluationId,
      outcome: result.outcome,
      triggeredRerun: result.triggeredRerun,
    });
  });

  evaluationWorker.on('failed', (job, error) => {
    console.error(`[EvaluationWorker] Job ${job?.id} failed`, {
      error: error.message,
      attemptsMade: job?.attemptsMade,
    });
  });

  evaluationWorker.on('error', (error) => {
    console.error('[EvaluationWorker] Worker error:', error);
  });

  evaluationWorker.on('stalled', (jobId) => {
    console.warn(`[EvaluationWorker] Job ${jobId} stalled`);
  });

  return evaluationWorker;
}

/**
 * Get the current evaluation worker instance
 */
export function getEvaluationWorker(): Worker<EvaluationJobData, EvaluationJobResult> | null {
  return evaluationWorker;
}

/**
 * Stop the evaluation worker gracefully
 */
export async function stopEvaluationWorker(): Promise<void> {
  if (evaluationWorker) {
    await evaluationWorker.close();
    evaluationWorker = null;
  }
}

/**
 * Reset worker state (primarily for testing)
 */
export function resetEvaluationWorkerState(): void {
  evaluationWorker = null;
}

// Export the process function for testing
export { processEvaluationJob };
