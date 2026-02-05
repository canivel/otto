/**
 * Agent Evaluation Service
 * Handles PM agent evaluations of completed runs
 */

import { eq, and, desc, count } from 'drizzle-orm';
import { getDb } from '../db/index.js';
import {
  agentEvaluations,
  runs,
  stories,
  agents,
  auditLogs,
  type AgentEvaluation,
  type NewAgentEvaluation,
  type EvaluationOutcome,
  type Run,
  type Story,
  type Agent,
} from '../db/schema/index.js';

// Re-export the EvaluationOutcome type for use in routes
export type { EvaluationOutcome };

/**
 * Options for listing evaluations with pagination
 */
export interface ListEvaluationsOptions {
  projectId?: string | undefined;
  runId?: string | undefined;
  storyId?: string | undefined;
  outcome?: EvaluationOutcome | undefined;
  limit?: number | undefined;
  offset?: number | undefined;
}

/**
 * Result of listing evaluations with pagination info
 */
export interface ListEvaluationsResult {
  evaluations: AgentEvaluation[];
  total: number;
  limit: number;
  offset: number;
}

/**
 * Evaluation with related details
 */
export interface EvaluationWithDetails extends AgentEvaluation {
  run?: Run | undefined;
  story?: Story | undefined;
  evaluatorAgent?: Agent | undefined;
}

/**
 * Data for creating an evaluation
 */
export interface CreateEvaluationData {
  evaluatorAgentId: string;
  runId: string;
  storyId?: string | undefined;
  outcome: EvaluationOutcome;
  overallScore?: number | undefined;
  scores?: Record<string, number> | undefined;
  summary?: string | undefined;
  strengths?: string[] | undefined;
  improvements?: string[] | undefined;
  recommendations?: string[] | undefined;
  rawResponse?: Record<string, unknown> | undefined;
}

/**
 * Project health metrics
 */
export interface ProjectHealthMetrics {
  totalRuns: number;
  totalEvaluations: number;
  averageScore: number;
  outcomeBreakdown: Record<EvaluationOutcome, number>;
  recentTrend: 'improving' | 'stable' | 'declining';
  topImprovementAreas: string[];
}

/**
 * Audit log context for recording mutations
 */
export interface AuditContext {
  userId: string | null;
  orgId: string;
  ipAddress?: string;
}

/**
 * Evaluation prompt template
 */
const EVALUATION_PROMPT_TEMPLATE = `
You are evaluating a completed development run. Analyze the work done and provide a structured evaluation.

## Story Details
Title: {{storyTitle}}
Description: {{storyDescription}}

## Acceptance Criteria
{{acceptanceCriteria}}

## Run Information
Agent: {{agentType}}
Duration: {{duration}}
Commit: {{commitSha}}

## Changes Made
{{runLogs}}

## Your Evaluation Task
Evaluate the work against the acceptance criteria and provide:

1. **Outcome** (one of: approved, needs_revision, rejected, blocked)
   - approved: Work meets all acceptance criteria AND external API integrations work
   - needs_revision: Minor issues that can be fixed with guidance
   - rejected: Significant issues, needs complete redo
   - blocked: Cannot evaluate due to external factors (missing API keys, etc.)

2. **Overall Score** (0-100)

3. **Category Scores** (0-100 each):
   - codeQuality: Code structure, readability, patterns
   - testCoverage: Test completeness and quality (including API integration tests)
   - acceptanceCriteriaMet: How well criteria are satisfied
   - documentation: Code comments and docs

4. **Summary**: Brief overview of your evaluation

5. **Strengths**: List 2-3 things done well

6. **Improvements**: List areas needing work

7. **Recommendations**: Specific action items for the next attempt (if not approved)

## CRITICAL: API Integration Verification

If this story involves external APIs (weather, maps, payment, email, etc.), you MUST verify:
- API credentials are configured and valid
- The integration code properly handles errors
- Integration tests exist that verify the API connection

**If the API Connectivity Verification section shows "failed" or "missing_credentials" for any service, you MUST NOT approve the story.** Mark it as "needs_revision" and include the API issue in your recommendations.

Respond in JSON format:
{
  "outcome": "approved|needs_revision|rejected|blocked",
  "overallScore": 85,
  "scores": {
    "codeQuality": 90,
    "testCoverage": 70,
    "acceptanceCriteriaMet": 85,
    "documentation": 80
  },
  "summary": "...",
  "strengths": ["...", "..."],
  "improvements": ["...", "..."],
  "recommendations": ["...", "..."]
}
`;

/**
 * Log an audit event for evaluation mutations
 */
async function logAuditEvent(
  context: AuditContext,
  action: string,
  resourceId: string,
  metadata?: Record<string, unknown>
): Promise<void> {
  const db = getDb();
  await db.insert(auditLogs).values({
    orgId: context.orgId,
    userId: context.userId,
    action,
    resourceType: 'agent_evaluation',
    resourceId,
    metadata,
    ipAddress: context.ipAddress,
  });
}

/**
 * Get an evaluation by ID
 */
export async function getEvaluationById(id: string): Promise<AgentEvaluation | null> {
  const db = getDb();

  const result = await db
    .select()
    .from(agentEvaluations)
    .where(eq(agentEvaluations.id, id))
    .limit(1);

  return result[0] ?? null;
}

/**
 * Get evaluation for a specific run
 */
export async function getEvaluationByRunId(runId: string): Promise<AgentEvaluation | null> {
  const db = getDb();

  const result = await db
    .select()
    .from(agentEvaluations)
    .where(eq(agentEvaluations.runId, runId))
    .orderBy(desc(agentEvaluations.createdAt))
    .limit(1);

  return result[0] ?? null;
}

/**
 * Get evaluation with full details
 */
export async function getEvaluationWithDetails(id: string): Promise<EvaluationWithDetails | null> {
  const db = getDb();

  const result = await db
    .select({
      evaluation: agentEvaluations,
      run: runs,
      story: stories,
      evaluatorAgent: agents,
    })
    .from(agentEvaluations)
    .leftJoin(runs, eq(agentEvaluations.runId, runs.id))
    .leftJoin(stories, eq(agentEvaluations.storyId, stories.id))
    .leftJoin(agents, eq(agentEvaluations.evaluatorAgentId, agents.id))
    .where(eq(agentEvaluations.id, id))
    .limit(1);

  if (!result[0]) return null;

  return {
    ...result[0].evaluation,
    run: result[0].run ?? undefined,
    story: result[0].story ?? undefined,
    evaluatorAgent: result[0].evaluatorAgent ?? undefined,
  };
}

/**
 * List evaluations for a project with pagination
 */
export async function listEvaluations(
  options: ListEvaluationsOptions
): Promise<ListEvaluationsResult> {
  const db = getDb();
  const { projectId, runId, storyId, outcome, limit = 50, offset = 0 } = options;

  // Build conditions
  const conditions = [];
  if (runId) conditions.push(eq(agentEvaluations.runId, runId));
  if (storyId) conditions.push(eq(agentEvaluations.storyId, storyId));
  if (outcome) conditions.push(eq(agentEvaluations.outcome, outcome));

  // If projectId is specified, we need to join with runs
  if (projectId) {
    const results = await db
      .select({
        evaluation: agentEvaluations,
      })
      .from(agentEvaluations)
      .innerJoin(runs, eq(agentEvaluations.runId, runs.id))
      .where(and(eq(runs.projectId, projectId), ...(conditions.length > 0 ? conditions : [])))
      .orderBy(desc(agentEvaluations.createdAt))
      .limit(limit)
      .offset(offset);

    const countResult = await db
      .select({ value: count() })
      .from(agentEvaluations)
      .innerJoin(runs, eq(agentEvaluations.runId, runs.id))
      .where(and(eq(runs.projectId, projectId), ...(conditions.length > 0 ? conditions : [])));

    return {
      evaluations: results.map((r) => r.evaluation),
      total: countResult[0]?.value ?? 0,
      limit,
      offset,
    };
  }

  // Without projectId, just filter by other conditions
  const evaluationList = await db
    .select()
    .from(agentEvaluations)
    .where(conditions.length > 0 ? and(...conditions) : undefined)
    .orderBy(desc(agentEvaluations.createdAt))
    .limit(limit)
    .offset(offset);

  const countResult = await db
    .select({ value: count() })
    .from(agentEvaluations)
    .where(conditions.length > 0 ? and(...conditions) : undefined);

  return {
    evaluations: evaluationList,
    total: countResult[0]?.value ?? 0,
    limit,
    offset,
  };
}

/**
 * Get evaluations for a story
 */
export async function getEvaluationsByStory(storyId: string): Promise<AgentEvaluation[]> {
  const db = getDb();

  return db
    .select()
    .from(agentEvaluations)
    .where(eq(agentEvaluations.storyId, storyId))
    .orderBy(desc(agentEvaluations.createdAt));
}

/**
 * Create an evaluation
 */
export async function createEvaluation(
  data: CreateEvaluationData,
  context: AuditContext
): Promise<AgentEvaluation> {
  const db = getDb();

  const newEvaluation: NewAgentEvaluation = {
    evaluatorAgentId: data.evaluatorAgentId,
    runId: data.runId,
    storyId: data.storyId,
    outcome: data.outcome,
    overallScore: data.overallScore,
    scores: data.scores,
    summary: data.summary,
    strengths: data.strengths,
    improvements: data.improvements,
    recommendations: data.recommendations,
    rawResponse: data.rawResponse,
    triggeredRerun: false,
  };

  const inserted = await db.insert(agentEvaluations).values(newEvaluation).returning();

  const evaluation = inserted[0];
  if (!evaluation) {
    throw new Error('Failed to create evaluation');
  }

  // Log audit event
  await logAuditEvent(context, 'agent_evaluation.create', evaluation.id, {
    runId: data.runId,
    outcome: data.outcome,
    overallScore: data.overallScore,
  });

  return evaluation;
}

/**
 * Mark an evaluation as having triggered a re-run
 */
export async function markEvaluationRerun(
  evaluationId: string,
  rerunId: string
): Promise<AgentEvaluation> {
  const db = getDb();

  const updated = await db
    .update(agentEvaluations)
    .set({
      triggeredRerun: true,
      rerunId,
    })
    .where(eq(agentEvaluations.id, evaluationId))
    .returning();

  const evaluation = updated[0];
  if (!evaluation) {
    throw new Error('Failed to update evaluation');
  }

  return evaluation;
}

/**
 * Get project health metrics from evaluations
 */
export async function getProjectHealthMetrics(projectId: string): Promise<ProjectHealthMetrics> {
  const db = getDb();

  // Get total runs for the project
  const runsCountResult = await db
    .select({ value: count() })
    .from(runs)
    .where(eq(runs.projectId, projectId));

  const totalRuns = runsCountResult[0]?.value ?? 0;

  // Get all evaluations for this project's runs
  const evaluations = await db
    .select({
      evaluation: agentEvaluations,
    })
    .from(agentEvaluations)
    .innerJoin(runs, eq(agentEvaluations.runId, runs.id))
    .where(eq(runs.projectId, projectId))
    .orderBy(desc(agentEvaluations.createdAt));

  const totalEvaluations = evaluations.length;

  // Calculate average score
  const scores = evaluations
    .map((e) => e.evaluation.overallScore)
    .filter((s): s is number => s !== null);
  const averageScore = scores.length > 0 ? scores.reduce((a, b) => a + b, 0) / scores.length : 0;

  // Calculate outcome breakdown
  const outcomeBreakdown: Record<EvaluationOutcome, number> = {
    approved: 0,
    needs_revision: 0,
    rejected: 0,
    blocked: 0,
  };
  for (const e of evaluations) {
    outcomeBreakdown[e.evaluation.outcome]++;
  }

  // Calculate recent trend (compare last 5 vs previous 5)
  let recentTrend: 'improving' | 'stable' | 'declining' = 'stable';
  if (scores.length >= 10) {
    const recent5 = scores.slice(0, 5);
    const previous5 = scores.slice(5, 10);
    const recentAvg = recent5.reduce((a, b) => a + b, 0) / 5;
    const previousAvg = previous5.reduce((a, b) => a + b, 0) / 5;

    if (recentAvg - previousAvg > 5) {
      recentTrend = 'improving';
    } else if (previousAvg - recentAvg > 5) {
      recentTrend = 'declining';
    }
  }

  // Aggregate improvement areas
  const improvementCounts: Record<string, number> = {};
  for (const e of evaluations) {
    const improvements = e.evaluation.improvements ?? [];
    for (const imp of improvements) {
      // Normalize the improvement text to a category
      const category = categorizeImprovement(imp);
      improvementCounts[category] = (improvementCounts[category] ?? 0) + 1;
    }
  }

  // Get top improvement areas
  const topImprovementAreas = Object.entries(improvementCounts)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5)
    .map(([area]) => area);

  return {
    totalRuns,
    totalEvaluations,
    averageScore: Math.round(averageScore * 10) / 10,
    outcomeBreakdown,
    recentTrend,
    topImprovementAreas,
  };
}

/**
 * Categorize an improvement comment into a category
 */
function categorizeImprovement(improvement: string): string {
  const lower = improvement.toLowerCase();

  if (/test|coverage|spec/.test(lower)) return 'Test Coverage';
  if (/document|comment|readme/.test(lower)) return 'Documentation';
  if (/error|exception|handle/.test(lower)) return 'Error Handling';
  if (/type|typescript|interface/.test(lower)) return 'Type Safety';
  if (/performance|optimize|efficient/.test(lower)) return 'Performance';
  if (/security|auth|permission/.test(lower)) return 'Security';
  if (/style|format|lint/.test(lower)) return 'Code Style';
  if (/refactor|structure|organize/.test(lower)) return 'Code Structure';

  return 'General';
}

/**
 * Build an evaluation prompt for the PM agent
 */
export function buildEvaluationPrompt(
  story: Story,
  run: Run,
  runLogs: string
): string {
  let acceptanceCriteria = 'No acceptance criteria specified';
  if (story.acceptanceCriteria && Array.isArray(story.acceptanceCriteria)) {
    acceptanceCriteria = story.acceptanceCriteria
      .map((c, i) => `${i + 1}. ${c}`)
      .join('\n');
  }

  const duration = run.durationMs
    ? `${Math.round(run.durationMs / 1000)}s`
    : 'Unknown';

  return EVALUATION_PROMPT_TEMPLATE
    .replace('{{storyTitle}}', story.title)
    .replace('{{storyDescription}}', story.description ?? 'No description')
    .replace('{{acceptanceCriteria}}', acceptanceCriteria)
    .replace('{{agentType}}', run.agent)
    .replace('{{duration}}', duration)
    .replace('{{commitSha}}', run.commitSha ?? 'No commit')
    .replace('{{runLogs}}', runLogs.slice(0, 10000)); // Limit log size
}

/**
 * Parse the PM agent's evaluation response
 */
export function parseEvaluationResponse(response: string): Partial<CreateEvaluationData> | null {
  try {
    // Try to extract JSON from the response
    const jsonMatch = response.match(/\{[\s\S]*\}/);
    if (!jsonMatch) return null;

    const parsed = JSON.parse(jsonMatch[0]);

    // Validate required fields
    if (!parsed.outcome || !['approved', 'needs_revision', 'rejected', 'blocked'].includes(parsed.outcome)) {
      return null;
    }

    return {
      outcome: parsed.outcome,
      overallScore: typeof parsed.overallScore === 'number' ? parsed.overallScore : undefined,
      scores: typeof parsed.scores === 'object' ? parsed.scores : undefined,
      summary: typeof parsed.summary === 'string' ? parsed.summary : undefined,
      strengths: Array.isArray(parsed.strengths) ? parsed.strengths : undefined,
      improvements: Array.isArray(parsed.improvements) ? parsed.improvements : undefined,
      recommendations: Array.isArray(parsed.recommendations) ? parsed.recommendations : undefined,
    };
  } catch {
    return null;
  }
}

/**
 * Get the count of evaluation attempts for a story
 */
export async function getStoryEvaluationAttempts(storyId: string): Promise<number> {
  const db = getDb();

  const result = await db
    .select({ value: count() })
    .from(agentEvaluations)
    .where(eq(agentEvaluations.storyId, storyId));

  return result[0]?.value ?? 0;
}

/**
 * Get the most recent evaluation recommendations for a story
 */
export async function getLatestRecommendations(storyId: string): Promise<string[]> {
  const db = getDb();

  const result = await db
    .select({ recommendations: agentEvaluations.recommendations })
    .from(agentEvaluations)
    .where(eq(agentEvaluations.storyId, storyId))
    .orderBy(desc(agentEvaluations.createdAt))
    .limit(1);

  return result[0]?.recommendations ?? [];
}
