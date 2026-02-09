/**
 * PM Agent Monitor Service
 * Provides always-on monitoring for each project's PM Agent
 * Runs continuously to detect and fix issues, stuck stories, and manage work
 */

import { spawn } from 'child_process';
import { eq, and, desc, lt, sql, ne, or, isNull, count, inArray, gte, notExists } from 'drizzle-orm';
import { getDb } from '../db/index.js';
import {
  projects,
  prds,
  stories,
  runs,
  featureRequests,
  projectOrchestration,
  systemHealthEvents,
  type Story,
  type FeatureRequest,
} from '../db/schema/index.js';
import { createQuestion } from './pmQuestionService.js';
import { agentEvaluations } from '../db/schema/index.js';
import { scanStoryForDependencies, summarizeDependencies, type StoryDependency } from './storyDependencyService.js';
import logger from '../utils/logger.js';

/**
 * PM Agent Monitor configuration
 */
export interface PmMonitorConfig {
  /** How often to run checks (in milliseconds) */
  checkIntervalMs: number;
  /** How long before a story is considered stuck (in minutes) */
  stuckThresholdMinutes: number;
  /** Maximum validation failures before escalating */
  maxValidationFailures: number;
  /** Whether to auto-fix issues */
  autoRemediate: boolean;
  /** Whether to auto-create new stories for blockers */
  autoCreateStoriesForBlockers: boolean;
}

/**
 * Default PM Monitor configuration
 */
export const DEFAULT_PM_MONITOR_CONFIG: PmMonitorConfig = {
  checkIntervalMs: 60000, // 1 minute
  stuckThresholdMinutes: 30, // 30 minutes
  maxValidationFailures: 3,
  autoRemediate: true,
  autoCreateStoriesForBlockers: true,
};

/**
 * Health check result for a project
 */
export interface ProjectHealthCheck {
  projectId: string;
  projectName: string;
  status: 'healthy' | 'warning' | 'critical';
  issues: ProjectIssue[];
  recommendations: string[];
  lastCheckedAt: Date;
}

/**
 * Issue detected by PM Agent
 */
export interface ProjectIssue {
  type: 'stuck_story' | 'blocked_story' | 'failed_run' | 'missing_dependency' |
        'validation_failure' | 'stale_feature_request' | 'circular_dependency' |
        'orphaned_story' | 'no_progress' | 'orchestration_stalled' | 'orchestration_missing';
  severity: 'low' | 'medium' | 'high' | 'critical';
  description: string;
  affectedEntityId?: string;
  affectedEntityType?: 'story' | 'run' | 'feature_request' | 'project';
  suggestedAction?: string;
  autoRemediable: boolean;
}

/**
 * Remediation action taken by PM Agent
 */
export interface RemediationAction {
  type: 'reopen_story' | 'add_feedback' | 'adjust_priority' | 'unblock_story' |
        'cancel_run' | 'create_story' | 'notify_user' | 'reactivate_orchestration' | 'create_orchestration' | 'create_question';
  entityId: string;
  entityType: 'story' | 'run' | 'feature_request' | 'project';
  description: string;
  success: boolean;
  error?: string;
}

/**
 * PM Agent Monitor result
 */
export interface MonitorResult {
  projectId: string;
  healthCheck: ProjectHealthCheck;
  remediationActions: RemediationAction[];
  runAt: Date;
}

/**
 * Check if Claude CLI is available for PM analysis
 */
async function isClaudeCliAvailable(): Promise<boolean> {
  return new Promise((resolve) => {
    const child = spawn('claude', ['--version'], {
      stdio: ['pipe', 'pipe', 'pipe'],
      shell: true,
    });
    child.on('error', () => resolve(false));
    child.on('close', (code) => resolve(code === 0));
    setTimeout(() => {
      child.kill();
      resolve(false);
    }, 5000);
  });
}

/**
 * Call Claude CLI with a prompt and return the response text
 */
async function callClaudeForAnalysis(prompt: string): Promise<string | null> {
  const cliAvailable = await isClaudeCliAvailable();
  if (!cliAvailable) {
    return null;
  }

  return new Promise((resolve) => {
    const child = spawn('claude', ['--print'], {
      stdio: ['pipe', 'pipe', 'pipe'],
      shell: true,
      env: { ...process.env, NO_COLOR: '1', FORCE_COLOR: '0' },
    });

    let output = '';
    child.stdin?.write(prompt);
    child.stdin?.end();
    child.stdout?.on('data', (data: Buffer) => { output += data.toString(); });
    child.on('close', (code) => {
      resolve(code === 0 ? output.trim() : null);
    });
    child.on('error', () => resolve(null));

    // Timeout after 60 seconds for analysis
    setTimeout(() => {
      child.kill();
      resolve(null);
    }, 60000);
  });
}

/**
 * Pattern-based fallback to detect question type from evaluation data.
 * Used when Claude analysis fails or returns null.
 */
function detectQuestionTypeFromPatterns(
  evalSummary: string,
  recommendations: string[],
  improvements: string[],
  story: Story,
  storyDeps: StoryDependency[]
): { questionType: string; question: string; context: string; secretKey?: string | null } {
  // Combine all text sources for pattern scanning
  const allText = [
    evalSummary,
    ...recommendations,
    ...improvements,
    story.title ?? '',
    story.description ?? '',
    ...(story.pmFeedback ?? []),
  ].join(' ');

  // Credential/API key error patterns
  const secretPatterns = [
    /\bapi[_\s-]?key\b/i,
    /\bcredential/i,
    /\bsecret[_\s-]?key\b/i,
    /\bauth(?:entication|orization)?\s*(?:fail|error|invalid|missing)/i,
    /\bhttp\s*40[13]\b/i,
    /\bunauthorized\b/i,
    /\bforbidden\b/i,
    /\bmissing[_\s-]?credentials?\b/i,
    /\bnot\s*configured\b/i,
    /\binvalid\s*(?:api|token|key|credential)/i,
    /\baccess[_\s-]?token\b.*(?:missing|invalid|required)/i,
  ];

  const isSecretIssue = secretPatterns.some((p) => p.test(allText));

  if (isSecretIssue) {
    let detectedSecretKey: string | null = null;
    let detectedService = 'external service';

    // Strategy 1: Use story dependency scanner (most reliable — reuses DEPENDENCY_PATTERNS)
    if (storyDeps.length > 0) {
      const apiKeyDep = storyDeps.find((d) => d.type === 'api_key') ?? storyDeps[0]!;
      detectedSecretKey = apiKeyDep.envVarName;
      detectedService = apiKeyDep.service;
    }

    // Strategy 2: Extract env var name directly from evaluation text
    if (!detectedSecretKey) {
      const envVarMatch = allText.match(/\b([A-Z][A-Z0-9_]{2,}_(?:KEY|TOKEN|SECRET|URL|PASSWORD))\b/);
      if (envVarMatch?.[1]) {
        detectedSecretKey = envVarMatch[1];
      }
    }

    // Strategy 3: Detect service name and generate env var
    if (!detectedSecretKey) {
      const servicePatterns: Array<{ pattern: RegExp; key: string; service: string }> = [
        { pattern: /\b(?:openweather(?:map)?)\b/i, key: 'OPENWEATHER_API_KEY', service: 'OpenWeatherMap' },
        { pattern: /\b(?:google\s*maps?)\b/i, key: 'GOOGLE_MAPS_API_KEY', service: 'Google Maps' },
        { pattern: /\b(?:stripe)\b/i, key: 'STRIPE_SECRET_KEY', service: 'Stripe' },
        { pattern: /\b(?:twilio)\b/i, key: 'TWILIO_AUTH_TOKEN', service: 'Twilio' },
        { pattern: /\b(?:sendgrid)\b/i, key: 'SENDGRID_API_KEY', service: 'SendGrid' },
        { pattern: /\b(?:mapbox)\b/i, key: 'MAPBOX_ACCESS_TOKEN', service: 'Mapbox' },
        { pattern: /\b(?:firebase)\b/i, key: 'FIREBASE_API_KEY', service: 'Firebase' },
        { pattern: /\b(?:supabase)\b/i, key: 'SUPABASE_ANON_KEY', service: 'Supabase' },
      ];

      for (const { pattern, key, service } of servicePatterns) {
        if (pattern.test(allText)) {
          detectedSecretKey = key;
          detectedService = service;
          break;
        }
      }
    }

    // Last resort: generic API key
    if (!detectedSecretKey) {
      detectedSecretKey = 'API_KEY';
    }

    return {
      questionType: 'secret',
      question: `Story "${story.title}" is blocked because the ${detectedService} API key/credential is missing or invalid. Please provide the value for \`${detectedSecretKey}\`.`,
      context: `The PM evaluation indicates authentication/credential failures. ${evalSummary.slice(0, 300)}`,
      secretKey: detectedSecretKey,
    };
  }

  // Default fallback for genuinely ambiguous cases
  return {
    questionType: 'clarification',
    question: `Story "${story.title}" has been blocked after ${story.validationFailures} failed validation attempts. What additional information or configuration is needed to complete this work?`,
    context: `Latest evaluation: ${evalSummary.slice(0, 300)}`,
  };
}

/**
 * Get PRD IDs for a project
 */
async function getPrdIdsForProject(projectId: string): Promise<string[]> {
  const db = getDb();
  const result = await db
    .select({ id: prds.id })
    .from(prds)
    .where(eq(prds.projectId, projectId));
  return result.map(r => r.id);
}

/**
 * Get stuck stories (in_progress for too long)
 */
async function getStuckStories(
  projectId: string,
  thresholdMinutes: number
): Promise<Story[]> {
  const db = getDb();
  const threshold = new Date(Date.now() - thresholdMinutes * 60 * 1000);

  // Get PRD IDs for this project
  const prdIds = await getPrdIdsForProject(projectId);
  if (prdIds.length === 0) return [];

  // Get stories that have been in_progress with no recent run activity
  // Exclude stories that have an active (running) run - those are actively being worked on
  const result = await db
    .select()
    .from(stories)
    .where(
      and(
        inArray(stories.prdId, prdIds),
        eq(stories.status, 'in_progress'),
        or(
          isNull(stories.lastValidatedAt),
          lt(stories.lastValidatedAt, threshold)
        ),
        // Don't flag stories as stuck if they have an active run
        notExists(
          db.select({ id: runs.id })
            .from(runs)
            .where(
              and(
                eq(runs.storyId, stories.id),
                eq(runs.status, 'running')
              )
            )
        ),
        // Don't flag stories with a recent successful run awaiting PM evaluation
        notExists(
          db.select({ id: runs.id })
            .from(runs)
            .where(
              and(
                eq(runs.storyId, stories.id),
                eq(runs.status, 'success'),
                gte(runs.completedAt, threshold)
              )
            )
        )
      )
    );

  return result;
}

/**
 * Get blocked stories with unmet dependencies
 */
async function getBlockedStories(projectId: string): Promise<Story[]> {
  const db = getDb();

  // Get PRD IDs for this project
  const prdIds = await getPrdIdsForProject(projectId);
  if (prdIds.length === 0) return [];

  // Get all stories for the project
  const allStories = await db
    .select()
    .from(stories)
    .where(inArray(stories.prdId, prdIds));

  const storyMap = new Map(allStories.map(story => [story.storyId, story]));
  const blockedStories: Story[] = [];

  for (const story of allStories) {
    if (story.status === 'blocked' && story.dependsOn && story.dependsOn.length > 0) {
      // Check if all dependencies are met
      const unmetDeps = story.dependsOn.filter(depId => {
        const dep = storyMap.get(depId);
        return dep && dep.status !== 'done';
      });

      if (unmetDeps.length > 0) {
        blockedStories.push(story);
      }
    }
  }

  return blockedStories;
}

/**
 * Get stories with repeated validation failures
 */
async function getRepeatedlyFailingStories(
  projectId: string,
  maxFailures: number
): Promise<Story[]> {
  const db = getDb();

  // Get PRD IDs for this project
  const prdIds = await getPrdIdsForProject(projectId);
  if (prdIds.length === 0) return [];

  const result = await db
    .select()
    .from(stories)
    .where(
      and(
        inArray(stories.prdId, prdIds),
        gte(stories.validationFailures, maxFailures),
        ne(stories.status, 'done')
      )
    );

  return result;
}

/**
 * Get stories that are blocked due to repeated validation failures
 * (status = 'blocked', validationFailures >= 3, no existing pending question)
 */
async function getValidationBlockedStories(projectId: string): Promise<Story[]> {
  const db = getDb();

  const prdIds = await getPrdIdsForProject(projectId);
  if (prdIds.length === 0) return [];

  return db
    .select()
    .from(stories)
    .where(
      and(
        inArray(stories.prdId, prdIds),
        eq(stories.status, 'blocked'),
        gte(stories.validationFailures, 3)
      )
    );
}

/**
 * Get stale pending feature requests
 */
async function getStaleFeatureRequests(
  projectId: string,
  staleThresholdMinutes: number
): Promise<FeatureRequest[]> {
  const db = getDb();
  const threshold = new Date(Date.now() - staleThresholdMinutes * 60 * 1000);

  const result = await db
    .select()
    .from(featureRequests)
    .where(
      and(
        eq(featureRequests.projectId, projectId),
        eq(featureRequests.status, 'pending'),
        lt(featureRequests.createdAt, threshold)
      )
    );

  return result;
}

/**
 * Get failed runs without retry
 * @internal Reserved for future remediation use
 */
export async function getFailedRunsWithoutRetry(projectId: string): Promise<typeof runs.$inferSelect[]> {
  const db = getDb();
  const oneHourAgo = new Date(Date.now() - 60 * 60 * 1000);

  const result = await db
    .select()
    .from(runs)
    .where(
      and(
        eq(runs.projectId, projectId),
        eq(runs.status, 'failed'),
        lt(runs.completedAt, oneHourAgo)
      )
    )
    .orderBy(desc(runs.completedAt))
    .limit(10);

  return result;
}

/**
 * Detect circular dependencies in stories
 */
async function detectCircularDependencies(projectId: string): Promise<string[][]> {
  const db = getDb();

  // Get PRD IDs for this project
  const prdIds = await getPrdIdsForProject(projectId);
  if (prdIds.length === 0) return [];

  const allStories = await db
    .select()
    .from(stories)
    .where(inArray(stories.prdId, prdIds));

  const storyMap = new Map(allStories.map(story => [story.storyId, story]));
  const cycles: string[][] = [];

  // Simple cycle detection using DFS
  function findCycle(startId: string, visited: Set<string>, path: string[]): string[] | null {
    if (visited.has(startId)) {
      const cycleStart = path.indexOf(startId);
      if (cycleStart !== -1) {
        return path.slice(cycleStart);
      }
      return null;
    }

    const story = storyMap.get(startId);
    if (!story || !story.dependsOn) return null;

    visited.add(startId);
    path.push(startId);

    for (const depId of story.dependsOn) {
      const cycle = findCycle(depId, visited, path);
      if (cycle) return cycle;
    }

    path.pop();
    return null;
  }

  for (const [storyId] of storyMap) {
    const cycle = findCycle(storyId, new Set(), []);
    if (cycle && !cycles.some(c => c.length === cycle.length && c.every((id, i) => id === cycle[i]))) {
      cycles.push(cycle);
    }
  }

  return cycles;
}

/**
 * Check project progress (no stories completed recently)
 */
async function checkProjectProgress(projectId: string): Promise<boolean> {
  const db = getDb();
  const oneDayAgo = new Date(Date.now() - 24 * 60 * 60 * 1000);

  // Get PRD IDs for this project
  const prdIds = await getPrdIdsForProject(projectId);
  if (prdIds.length === 0) return true; // No PRDs means no stories to track

  const result = await db
    .select({ count: count() })
    .from(stories)
    .where(
      and(
        inArray(stories.prdId, prdIds),
        eq(stories.status, 'done'),
        gte(stories.completedAt, oneDayAgo)
      )
    );

  return (result[0]?.count ?? 0) > 0;
}

/**
 * Check if orchestration is stalled (completed but has open stories waiting)
 * Returns the count of open stories if stalled, 0 otherwise
 */
async function checkOrchestrationStalled(projectId: string): Promise<number> {
  const db = getDb();

  // Check orchestration status
  const orchResult = await db
    .select()
    .from(projectOrchestration)
    .where(eq(projectOrchestration.projectId, projectId))
    .limit(1);

  const orch = orchResult[0];
  // Only check if orchestration exists and is completed
  if (!orch || orch.status !== 'completed') {
    return 0;
  }

  // Get PRD IDs for this project
  const prdIds = await getPrdIdsForProject(projectId);
  if (prdIds.length === 0) return 0;

  // Count open stories that could be worked on
  const openStoriesResult = await db
    .select({ count: count() })
    .from(stories)
    .where(
      and(
        inArray(stories.prdId, prdIds),
        eq(stories.status, 'open')
      )
    );

  return openStoriesResult[0]?.count ?? 0;
}

/**
 * Check if orchestration is missing (no orchestration but has open stories waiting)
 * Returns the count of open stories if missing, 0 otherwise
 */
async function checkOrchestrationMissing(projectId: string): Promise<number> {
  const db = getDb();

  // Check orchestration status
  const orchResult = await db
    .select()
    .from(projectOrchestration)
    .where(eq(projectOrchestration.projectId, projectId))
    .limit(1);

  // Only check if orchestration doesn't exist
  if (orchResult.length > 0) {
    return 0;
  }

  // Get PRD IDs for this project
  const prdIds = await getPrdIdsForProject(projectId);
  if (prdIds.length === 0) return 0;

  // Count open stories that could be worked on
  const openStoriesResult = await db
    .select({ count: count() })
    .from(stories)
    .where(
      and(
        inArray(stories.prdId, prdIds),
        eq(stories.status, 'open')
      )
    );

  return openStoriesResult[0]?.count ?? 0;
}

/**
 * Run health check for a single project
 */
export async function runProjectHealthCheck(
  projectId: string,
  config: PmMonitorConfig = DEFAULT_PM_MONITOR_CONFIG
): Promise<ProjectHealthCheck> {
  const db = getDb();
  const issues: ProjectIssue[] = [];
  const recommendations: string[] = [];

  // Get project info
  const projectResult = await db
    .select()
    .from(projects)
    .where(eq(projects.id, projectId))
    .limit(1);

  const project = projectResult[0];
  if (!project) {
    return {
      projectId,
      projectName: 'Unknown',
      status: 'critical',
      issues: [{
        type: 'no_progress',
        severity: 'critical',
        description: 'Project not found',
        autoRemediable: false,
      }],
      recommendations: [],
      lastCheckedAt: new Date(),
    };
  }

  // Check for stuck stories
  const stuckStories = await getStuckStories(projectId, config.stuckThresholdMinutes);
  for (const story of stuckStories) {
    issues.push({
      type: 'stuck_story',
      severity: 'high',
      description: `Story ${story.storyId} has been in progress for too long`,
      affectedEntityId: story.id,
      affectedEntityType: 'story',
      suggestedAction: 'Investigate run logs and consider reopening',
      autoRemediable: true,
    });
  }

  // Check for blocked stories (dependency blocks)
  const blockedStories = await getBlockedStories(projectId);
  for (const story of blockedStories) {
    issues.push({
      type: 'blocked_story',
      severity: 'medium',
      description: `Story ${story.storyId} is blocked on unmet dependencies: ${story.dependsOn?.join(', ')}`,
      affectedEntityId: story.id,
      affectedEntityType: 'story',
      suggestedAction: 'Complete dependency stories first',
      autoRemediable: false,
    });
  }

  // Check for stories blocked due to validation failures (PM needs to analyze and ask user)
  const validationBlockedStories = await getValidationBlockedStories(projectId);
  for (const story of validationBlockedStories) {
    issues.push({
      type: 'blocked_story',
      severity: 'high',
      description: `Story ${story.storyId} blocked after ${story.validationFailures} validation failures`,
      affectedEntityId: story.id,
      affectedEntityType: 'story',
      suggestedAction: 'Analyze failure pattern and ask user for required information',
      autoRemediable: true,
    });
  }

  // Check for validation failures
  const failingStories = await getRepeatedlyFailingStories(projectId, config.maxValidationFailures);
  for (const story of failingStories) {
    issues.push({
      type: 'validation_failure',
      severity: 'high',
      description: `Story ${story.storyId} has failed validation ${story.validationFailures} times`,
      affectedEntityId: story.id,
      affectedEntityType: 'story',
      suggestedAction: 'Review acceptance criteria or simplify requirements',
      autoRemediable: true,
    });
  }

  // Check for stale feature requests
  const staleRequests = await getStaleFeatureRequests(projectId, 60); // 1 hour
  for (const fr of staleRequests) {
    issues.push({
      type: 'stale_feature_request',
      severity: 'medium',
      description: `Feature request "${fr.title}" has been pending for over an hour`,
      affectedEntityId: fr.id,
      affectedEntityType: 'feature_request',
      suggestedAction: 'Process feature request to generate stories',
      autoRemediable: true,
    });
  }

  // Check for circular dependencies
  const cycles = await detectCircularDependencies(projectId);
  for (const cycle of cycles) {
    issues.push({
      type: 'circular_dependency',
      severity: 'critical',
      description: `Circular dependency detected: ${cycle.join(' -> ')} -> ${cycle[0]}`,
      autoRemediable: false,
    });
    recommendations.push(`Break circular dependency by removing one of the dependsOn relationships in: ${cycle.join(', ')}`);
  }

  // Check project progress
  const hasProgress = await checkProjectProgress(projectId);
  if (!hasProgress) {
    issues.push({
      type: 'no_progress',
      severity: 'medium',
      description: 'No stories completed in the last 24 hours',
      autoRemediable: false,
    });
    recommendations.push('Review blocked stories and orchestration status');
  }

  // Check for stalled orchestration (completed but has open stories)
  const stalledOpenCount = await checkOrchestrationStalled(projectId);
  if (stalledOpenCount > 0) {
    issues.push({
      type: 'orchestration_stalled',
      severity: 'high',
      description: `Orchestration is marked completed but ${stalledOpenCount} open stories are waiting`,
      affectedEntityId: projectId,
      affectedEntityType: 'project',
      suggestedAction: 'Reactivate orchestration to process pending stories',
      autoRemediable: true,
    });
    recommendations.push(`Reactivate orchestration - ${stalledOpenCount} stories are ready to be processed`);
  }

  // Check for missing orchestration (no orchestration but has open stories)
  const missingOpenCount = await checkOrchestrationMissing(projectId);
  if (missingOpenCount > 0) {
    issues.push({
      type: 'orchestration_missing',
      severity: 'high',
      description: `No orchestration configured but ${missingOpenCount} open stories are waiting`,
      affectedEntityId: projectId,
      affectedEntityType: 'project',
      suggestedAction: 'Configure orchestration to start processing stories',
      autoRemediable: true,
    });
    recommendations.push(`Configure orchestration - ${missingOpenCount} stories are ready to be processed`);
  }

  // Determine overall status
  let status: 'healthy' | 'warning' | 'critical' = 'healthy';
  if (issues.some(i => i.severity === 'critical')) {
    status = 'critical';
  } else if (issues.some(i => i.severity === 'high')) {
    status = 'warning';
  } else if (issues.length > 3) {
    status = 'warning';
  }

  // Generate recommendations
  if (stuckStories.length > 0) {
    recommendations.push(`Review ${stuckStories.length} stuck stories and consider adjusting complexity`);
  }
  if (blockedStories.length > 0) {
    recommendations.push(`Prioritize completing dependencies for ${blockedStories.length} blocked stories`);
  }

  return {
    projectId,
    projectName: project.name,
    status,
    issues,
    recommendations,
    lastCheckedAt: new Date(),
  };
}

/**
 * Attempt to remediate an issue
 */
export async function remediateIssue(
  issue: ProjectIssue,
  _projectId: string
): Promise<RemediationAction | null> {
  if (!issue.autoRemediable || !issue.affectedEntityId) {
    return null;
  }

  const db = getDb();

  switch (issue.type) {
    case 'stuck_story': {
      // Safety check: don't reopen if there's an active run for this story
      const activeRuns = await db
        .select({ id: runs.id })
        .from(runs)
        .where(
          and(
            eq(runs.storyId, issue.affectedEntityId),
            eq(runs.status, 'running')
          )
        )
        .limit(1);

      if (activeRuns.length > 0) {
        logger.info('[PMMonitor] Skipping stuck_story remediation - story has active run', {
          storyId: issue.affectedEntityId,
          runId: activeRuns[0]?.id,
        });
        return null;
      }

      // Safety check: don't reopen blocked stories or those that hit validation limit
      const [stuckStory] = await db
        .select({ status: stories.status, validationFailures: stories.validationFailures })
        .from(stories)
        .where(eq(stories.id, issue.affectedEntityId))
        .limit(1);

      if (stuckStory?.status === 'blocked' || (stuckStory?.validationFailures ?? 0) >= 3) {
        logger.info('[PMMonitor] Skipping stuck_story remediation - story is blocked or hit validation limit', {
          storyId: issue.affectedEntityId,
          status: stuckStory?.status,
          validationFailures: stuckStory?.validationFailures,
        });
        return null;
      }

      // Reopen stuck story with feedback
      const result = await db
        .update(stories)
        .set({
          status: 'open',
          pmFeedback: sql`array_append(COALESCE(${stories.pmFeedback}, ARRAY[]::text[]), ${'PM Agent: Story was stuck, reopened for retry'})`,
        })
        .where(
          and(
            eq(stories.id, issue.affectedEntityId),
            sql`${stories.status} NOT IN ('blocked', 'done')`
          )
        )
        .returning();

      return {
        type: 'reopen_story',
        entityId: issue.affectedEntityId,
        entityType: 'story',
        description: 'Reopened stuck story for retry',
        success: result.length > 0,
      };
    }

    case 'validation_failure': {
      // Safety check: don't reopen blocked stories or those that hit validation limit
      const [failingStory] = await db
        .select({ status: stories.status, validationFailures: stories.validationFailures })
        .from(stories)
        .where(eq(stories.id, issue.affectedEntityId))
        .limit(1);

      if (failingStory?.status === 'blocked' || (failingStory?.validationFailures ?? 0) >= 3) {
        logger.info('[PMMonitor] Skipping validation_failure remediation - story is blocked or hit limit', {
          storyId: issue.affectedEntityId,
          status: failingStory?.status,
          validationFailures: failingStory?.validationFailures,
        });
        return null;
      }

      // Add feedback to guide next attempt
      const result = await db
        .update(stories)
        .set({
          status: 'open',
          priority: sql`GREATEST(0, ${stories.priority} - 10)`, // Lower priority
          pmFeedback: sql`array_append(COALESCE(${stories.pmFeedback}, ARRAY[]::text[]), ${'PM Agent: Multiple validation failures - lowered priority and reopened'})`,
        })
        .where(
          and(
            eq(stories.id, issue.affectedEntityId),
            sql`${stories.status} NOT IN ('blocked', 'done')`
          )
        )
        .returning();

      return {
        type: 'add_feedback',
        entityId: issue.affectedEntityId,
        entityType: 'story',
        description: 'Added PM feedback and lowered priority for failing story',
        success: result.length > 0,
      };
    }

    case 'blocked_story': {
      // PM Agent analyzes why the story is blocked and creates a question for the user
      const [blockedStory] = await db
        .select()
        .from(stories)
        .where(eq(stories.id, issue.affectedEntityId))
        .limit(1);

      if (!blockedStory || blockedStory.status !== 'blocked' || (blockedStory.validationFailures ?? 0) < 3) {
        return null;
      }

      // Check if we already have a pending question for this story
      const { pmQuestions } = await import('../db/schema/index.js');
      const existingQuestion = await db
        .select({ id: pmQuestions.id })
        .from(pmQuestions)
        .where(
          and(
            eq(pmQuestions.storyId, issue.affectedEntityId),
            eq(pmQuestions.status, 'pending')
          )
        )
        .limit(1);

      if (existingQuestion.length > 0) {
        logger.info('[PMMonitor] Blocked story already has pending question, skipping', {
          storyId: blockedStory.storyId,
        });
        return null;
      }

      // Get the latest evaluation with full details to understand the failure
      const [latestEval] = await db
        .select({
          summary: agentEvaluations.summary,
          outcome: agentEvaluations.outcome,
          recommendations: agentEvaluations.recommendations,
          improvements: agentEvaluations.improvements,
          strengths: agentEvaluations.strengths,
        })
        .from(agentEvaluations)
        .innerJoin(runs, eq(agentEvaluations.runId, runs.id))
        .where(eq(runs.storyId, issue.affectedEntityId))
        .orderBy(desc(agentEvaluations.createdAt))
        .limit(1);

      const evalSummary = latestEval?.summary ?? 'No evaluation details available';
      const evalRecommendations = latestEval?.recommendations ?? [];
      const evalImprovements = latestEval?.improvements ?? [];

      // Build enriched evaluation context with all available details
      let enrichedEvalContext = `Summary: ${evalSummary}`;
      if (evalRecommendations.length > 0) {
        enrichedEvalContext += `\n\nRecommendations from PM evaluation:\n${evalRecommendations.map((r, i) => `${i + 1}. ${r}`).join('\n')}`;
      }
      if (evalImprovements.length > 0) {
        enrichedEvalContext += `\n\nAreas needing improvement:\n${evalImprovements.map((r, i) => `${i + 1}. ${r}`).join('\n')}`;
      }

      // Detect external API dependencies from story content
      const storyDeps = scanStoryForDependencies(blockedStory);
      if (storyDeps.length > 0) {
        enrichedEvalContext += `\n\nDetected external API dependencies:\n${summarizeDependencies(storyDeps)}`;
      }

      // Use Claude to analyze the failure and generate the right question
      const analysisPrompt = `You are a PM agent analyzing a blocked story that has failed validation ${blockedStory.validationFailures} times.

Story: ${blockedStory.storyId} - ${blockedStory.title}
Description: ${blockedStory.description ?? 'N/A'}

Latest PM evaluation details:
${enrichedEvalContext}

Previous PM feedback:
${(blockedStory.pmFeedback ?? []).slice(-6).join('\n')}

Based on this analysis, determine what the user needs to provide to unblock this story.

## Question Type Rules

You MUST classify the question into one of these types:

### "secret" type - Use when ANY of these apply:
- The evaluation mentions HTTP 401, HTTP 403, "unauthorized", "forbidden", "authentication failed"
- The evaluation mentions missing or invalid API keys, credentials, tokens, or secrets
- The story requires external API services and the credentials are missing or failing
- The recommendations include configuring or providing an API key
- When type is "secret", you MUST set "secretKey" to the env var name (e.g., "OPENWEATHER_API_KEY", "STRIPE_SECRET_KEY")

### "config" type - Use when:
- The issue is about choosing a configuration option (e.g., which database, deployment region)
- NOT about credentials, but about architectural or configuration choices

### "clarification" type - Use when:
- The issue is genuinely about ambiguous or unclear requirements
- Neither credentials nor configuration choices are the issue

Respond ONLY with this JSON (no other text):
\`\`\`json
{
  "questionType": "secret" | "config" | "clarification",
  "question": "The question to ask the user",
  "context": "Brief explanation of why this is needed",
  "secretKey": "ENV_VAR_NAME_IF_SECRET_TYPE_OR_NULL"
}
\`\`\`

IMPORTANT: If you detect ANY sign of missing API keys or credentials, you MUST use "secret" type with the appropriate secretKey.`;

      let questionData: { questionType: string; question: string; context: string; secretKey?: string | null } | null = null;

      try {
        const analysis = await callClaudeForAnalysis(analysisPrompt);
        if (analysis) {
          const jsonMatch = analysis.match(/```json\n?([\s\S]*?)\n?```/) || analysis.match(/\{[\s\S]*"question"[\s\S]*\}/);
          if (jsonMatch) {
            const parsed = JSON.parse(jsonMatch[1] || jsonMatch[0]);
            questionData = parsed;
          }
        }
      } catch (err) {
        logger.warn('[PMMonitor] Failed to parse Claude analysis for blocked story', { err });
      }

      // Fallback: pattern-based detection if Claude analysis failed
      if (!questionData) {
        questionData = detectQuestionTypeFromPatterns(
          evalSummary,
          evalRecommendations,
          evalImprovements,
          blockedStory,
          storyDeps
        );
      }

      // Get projectId from the story's PRD
      const [storyPrd] = await db
        .select({ projectId: prds.projectId })
        .from(prds)
        .where(eq(prds.id, blockedStory.prdId))
        .limit(1);

      if (!storyPrd) {
        return null;
      }

      try {
        const questionPayload: Parameters<typeof createQuestion>[0] = {
          projectId: storyPrd.projectId,
          storyId: blockedStory.id,
          question: questionData.question,
          questionType: questionData.questionType as 'secret' | 'config' | 'clarification',
          context: questionData.context,
          isBlocking: true,
          priority: 90,
          createdBy: 'pm_agent',
        };
        if (questionData.questionType === 'secret' && questionData.secretKey) {
          questionPayload.secretKey = questionData.secretKey;
        }
        await createQuestion(questionPayload);

        logger.info('[PMMonitor] Created question for blocked story', {
          storyId: blockedStory.storyId,
          questionType: questionData.questionType,
        });
      } catch (qErr) {
        logger.warn('[PMMonitor] Failed to create question for blocked story', { qErr });
      }

      return {
        type: 'create_question',
        entityId: issue.affectedEntityId,
        entityType: 'story',
        description: `PM Agent analyzed blocked story and asked user: ${questionData.question.slice(0, 100)}`,
        success: true,
      };
    }

    case 'stale_feature_request': {
      // Mark for processing (will be picked up by feature request worker)
      const result = await db
        .update(featureRequests)
        .set({
          status: 'processing',
          updatedAt: new Date(),
        })
        .where(
          and(
            eq(featureRequests.id, issue.affectedEntityId),
            eq(featureRequests.status, 'pending')
          )
        )
        .returning();

      return {
        type: 'adjust_priority',
        entityId: issue.affectedEntityId,
        entityType: 'feature_request',
        description: 'Triggered processing of stale feature request',
        success: result.length > 0,
      };
    }

    case 'orchestration_stalled': {
      // Reactivate orchestration to process pending stories
      const result = await db
        .update(projectOrchestration)
        .set({
          status: 'active',
          updatedAt: new Date(),
        })
        .where(
          and(
            eq(projectOrchestration.projectId, issue.affectedEntityId),
            eq(projectOrchestration.status, 'completed')
          )
        )
        .returning();

      logger.info('PM Agent reactivated stalled orchestration', {
        projectId: issue.affectedEntityId,
        success: result.length > 0,
      });

      return {
        type: 'reactivate_orchestration',
        entityId: issue.affectedEntityId,
        entityType: 'project',
        description: 'Reactivated orchestration to process pending stories',
        success: result.length > 0,
      };
    }

    case 'orchestration_missing': {
      // Create orchestration to start processing pending stories
      const result = await db
        .insert(projectOrchestration)
        .values({
          projectId: issue.affectedEntityId,
          status: 'active',
          maxConcurrentRuns: 1,
          activeRunCount: 0,
        })
        .returning();

      logger.info('PM Agent created missing orchestration', {
        projectId: issue.affectedEntityId,
        success: result.length > 0,
      });

      return {
        type: 'create_orchestration',
        entityId: issue.affectedEntityId,
        entityType: 'project',
        description: 'Created orchestration to start processing pending stories',
        success: result.length > 0,
      };
    }

    default:
      return null;
  }
}

/**
 * Run full PM Agent monitor cycle for a project
 */
export async function runPmAgentMonitor(
  projectId: string,
  config: PmMonitorConfig = DEFAULT_PM_MONITOR_CONFIG
): Promise<MonitorResult> {
  logger.info('Running PM Agent monitor', { projectId });

  // Run health check
  const healthCheck = await runProjectHealthCheck(projectId, config);

  // Record health check event
  const db = getDb();
  await db.insert(systemHealthEvents).values({
    eventType: healthCheck.status === 'healthy' ? 'pm_health_check_healthy' :
               healthCheck.status === 'warning' ? 'pm_health_check_warning' : 'pm_health_check_critical',
    projectId,
    details: {
      source: 'pm_agent_monitor',
      message: `PM Agent health check: ${healthCheck.status} (${healthCheck.issues.length} issues)`,
      projectName: healthCheck.projectName,
      issueCount: healthCheck.issues.length,
      issues: healthCheck.issues.slice(0, 5), // Limit for storage
    },
  });

  const remediationActions: RemediationAction[] = [];

  // Attempt remediation if enabled
  if (config.autoRemediate) {
    for (const issue of healthCheck.issues) {
      if (issue.autoRemediable) {
        const action = await remediateIssue(issue, projectId);
        if (action) {
          remediationActions.push(action);
          logger.info('PM Agent remediation action', {
            projectId,
            action: action.type,
            success: action.success,
          });
        }
      }
    }
  }

  return {
    projectId,
    healthCheck,
    remediationActions,
    runAt: new Date(),
  };
}

/**
 * Get all active projects that need monitoring
 */
export async function getProjectsForMonitoring(): Promise<string[]> {
  const db = getDb();

  // Get projects with active/completed orchestration or pending work
  // Include 'completed' projects because new stories may have been added
  const result = await db
    .select({ projectId: projects.id })
    .from(projects)
    .leftJoin(projectOrchestration, eq(projectOrchestration.projectId, projects.id))
    .where(
      and(
        eq(projects.status, 'active'),
        or(
          eq(projectOrchestration.status, 'active'),
          eq(projectOrchestration.status, 'completed'), // Monitor completed projects for new work
          isNull(projectOrchestration.status) // Projects without orchestration also need monitoring
        )
      )
    );

  return result.map(r => r.projectId);
}

/**
 * Run PM Agent monitor for all active projects
 */
export async function runGlobalPmMonitor(
  config: PmMonitorConfig = DEFAULT_PM_MONITOR_CONFIG
): Promise<MonitorResult[]> {
  const projectIds = await getProjectsForMonitoring();
  const results: MonitorResult[] = [];

  for (const projectId of projectIds) {
    try {
      const result = await runPmAgentMonitor(projectId, config);
      results.push(result);
    } catch (error) {
      logger.error('PM Agent monitor failed for project', {
        projectId,
        error: error instanceof Error ? error.message : 'Unknown error',
      });
    }
  }

  return results;
}

/**
 * Generate AI-powered analysis of project health using Claude
 */
export async function generateAiHealthAnalysis(
  healthCheck: ProjectHealthCheck
): Promise<string | null> {
  const cliAvailable = await isClaudeCliAvailable();
  if (!cliAvailable) {
    return null;
  }

  const prompt = `Analyze this project health check and provide actionable recommendations:

Project: ${healthCheck.projectName}
Status: ${healthCheck.status}

Issues:
${healthCheck.issues.map(i => `- [${i.severity}] ${i.type}: ${i.description}`).join('\n')}

Provide:
1. Root cause analysis (1-2 sentences)
2. Priority actions (top 3)
3. Prevention strategies

Keep response under 200 words. Be direct and actionable.`;

  return new Promise((resolve) => {
    const child = spawn('claude', ['--print'], {
      stdio: ['pipe', 'pipe', 'pipe'],
      shell: true,
      env: { ...process.env, NO_COLOR: '1' },
    });

    let output = '';
    child.stdin?.write(prompt);
    child.stdin?.end();
    child.stdout?.on('data', (data: Buffer) => { output += data.toString(); });
    child.on('close', (code) => {
      resolve(code === 0 ? output.trim() : null);
    });
    child.on('error', () => resolve(null));

    setTimeout(() => {
      child.kill();
      resolve(null);
    }, 30000);
  });
}
