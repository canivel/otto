/**
 * PM Validation Service
 *
 * Handles validation of completed work by PM agent:
 * 1. Verifies commits exist
 * 2. Checks if acceptance criteria are met
 * 3. Reopens stories with bug list if validation fails
 */

import { eq } from 'drizzle-orm';
import { getDb } from '../db/index.js';
import { stories, type Story, type Run } from '../db/schema/index.js';
import { logHealthEvent } from './healthMonitorService.js';
import { logger } from '../utils/logger.js';
import {
  buildWarningsPromptContext,
  type SystemWarning,
} from './systemWarningsService.js';

/**
 * Validation result from PM agent
 */
export interface ValidationResult {
  outcome: 'approved' | 'needs_revision' | 'rejected';
  commitVerified: boolean;
  testsPass: boolean | null;
  acceptanceCriteriaMet: AcceptanceCriterionResult[];
  bugList: string[];
  recommendations: string[];
}

/**
 * Individual acceptance criterion result
 */
export interface AcceptanceCriterionResult {
  criterion: string;
  met: boolean;
  evidence: string;
}

/**
 * Reopen a story with PM feedback
 * Called when validation fails and work needs to be redone
 */
export async function reopenStoryWithFeedback(
  storyId: string,
  bugList: string[],
  recommendations: string[]
): Promise<Story> {
  const db = getDb();

  // Get the current story
  const existingStory = await db
    .select()
    .from(stories)
    .where(eq(stories.id, storyId))
    .limit(1);

  const story = existingStory[0];
  if (!story) {
    throw new Error(`Story not found: ${storyId}`);
  }

  // Combine existing feedback with new feedback
  const existingFeedback = story.pmFeedback ?? [];
  const newFeedback = [
    ...existingFeedback,
    `[${new Date().toISOString()}] Validation failed:`,
    ...bugList.map((bug) => `  - BUG: ${bug}`),
    ...recommendations.map((rec) => `  - REC: ${rec}`),
  ];

  // Increment validation failures count
  const validationFailures = (story.validationFailures ?? 0) + 1;

  // Update the story
  const updateResult = await db
    .update(stories)
    .set({
      status: 'in_progress',
      pmFeedback: newFeedback,
      validationFailures,
      lastValidatedAt: new Date(),
      completedAt: null, // Reset completion
    })
    .where(eq(stories.id, storyId))
    .returning();

  const updatedStory = updateResult[0];
  if (!updatedStory) {
    throw new Error('Failed to update story');
  }

  // Log the event
  await logHealthEvent('story_reopened', {
    storyId,
    bugCount: bugList.length,
    recommendationCount: recommendations.length,
    validationFailures,
  });

  logger.info('[PMValidation] Story reopened with feedback', {
    storyId: story.storyId,
    bugCount: bugList.length,
    validationFailures,
  });

  return updatedStory;
}

/**
 * Mark a story as validated and done
 * Called when PM agent approves the work
 */
export async function approveStory(storyId: string): Promise<Story> {
  const db = getDb();

  const updateResult = await db
    .update(stories)
    .set({
      status: 'done',
      completedAt: new Date(),
      lastValidatedAt: new Date(),
    })
    .where(eq(stories.id, storyId))
    .returning();

  const story = updateResult[0];
  if (!story) {
    throw new Error(`Story not found: ${storyId}`);
  }

  logger.info('[PMValidation] Story approved', {
    storyId: story.storyId,
    validationFailures: story.validationFailures,
  });

  return story;
}

/**
 * Get validation history for a story
 */
export async function getStoryValidationHistory(storyId: string): Promise<{
  story: Story;
  failureCount: number;
  feedback: string[];
  lastValidated: Date | null;
}> {
  const db = getDb();

  const result = await db
    .select()
    .from(stories)
    .where(eq(stories.id, storyId))
    .limit(1);

  const story = result[0];
  if (!story) {
    throw new Error(`Story not found: ${storyId}`);
  }

  return {
    story,
    failureCount: story.validationFailures ?? 0,
    feedback: story.pmFeedback ?? [],
    lastValidated: story.lastValidatedAt,
  };
}

/**
 * Check if a story has exceeded max validation failures
 * Used to determine if story should be blocked or escalated
 */
export async function hasExceededValidationLimit(
  storyId: string,
  maxFailures: number = 3
): Promise<boolean> {
  const db = getDb();

  const result = await db
    .select({ validationFailures: stories.validationFailures })
    .from(stories)
    .where(eq(stories.id, storyId))
    .limit(1);

  const story = result[0];
  if (!story) {
    return false;
  }

  return (story.validationFailures ?? 0) >= maxFailures;
}

/**
 * Block a story due to repeated validation failures
 */
export async function blockStory(
  storyId: string,
  reason: string
): Promise<Story> {
  const db = getDb();

  // Get current feedback
  const existing = await db
    .select()
    .from(stories)
    .where(eq(stories.id, storyId))
    .limit(1);

  const story = existing[0];
  if (!story) {
    throw new Error(`Story not found: ${storyId}`);
  }

  const feedback = story.pmFeedback ?? [];
  feedback.push(`[${new Date().toISOString()}] BLOCKED: ${reason}`);

  const updateResult = await db
    .update(stories)
    .set({
      status: 'blocked',
      pmFeedback: feedback,
      lastValidatedAt: new Date(),
    })
    .where(eq(stories.id, storyId))
    .returning();

  const blocked = updateResult[0];
  if (!blocked) {
    throw new Error('Failed to block story');
  }

  logger.warn('[PMValidation] Story blocked due to repeated failures', {
    storyId: story.storyId,
    reason,
    validationFailures: story.validationFailures,
  });

  return blocked;
}

/**
 * Get the PM feedback for a story as structured data
 */
export function parsePmFeedback(feedback: string[]): {
  validationAttempts: number;
  bugs: string[];
  recommendations: string[];
  blocked: boolean;
  blockReason: string | null;
} {
  const bugs: string[] = [];
  const recommendations: string[] = [];
  let validationAttempts = 0;
  let blocked = false;
  let blockReason: string | null = null;

  for (const line of feedback) {
    if (line.includes('Validation failed:')) {
      validationAttempts++;
    } else if (line.includes('- BUG:')) {
      bugs.push(line.replace(/.*- BUG:\s*/, ''));
    } else if (line.includes('- REC:')) {
      recommendations.push(line.replace(/.*- REC:\s*/, ''));
    } else if (line.includes('BLOCKED:')) {
      blocked = true;
      blockReason = line.replace(/.*BLOCKED:\s*/, '');
    }
  }

  return {
    validationAttempts,
    bugs,
    recommendations,
    blocked,
    blockReason,
  };
}

/**
 * Build the PM validation prompt for evaluating work
 */
export function buildValidationPrompt(
  story: Story,
  run: Run,
  runLogs: string
): string {
  const acceptanceCriteria = story.acceptanceCriteria ?? [];
  const previousFeedback = story.pmFeedback ?? [];

  let prompt = `## Story Validation Request

### Story Details
- **ID**: ${story.storyId}
- **Title**: ${story.title}
- **Description**: ${story.description ?? 'No description provided'}

### Acceptance Criteria
${acceptanceCriteria.length > 0
  ? acceptanceCriteria.map((ac, i) => `${i + 1}. ${ac}`).join('\n')
  : 'No specific acceptance criteria defined.'
}

### Run Information
- **Run ID**: ${run.id}
- **Status**: ${run.status}
- **Commit SHA**: ${run.commitSha ?? 'Not available'}

### Run Logs (Last Activity)
\`\`\`
${runLogs}
\`\`\`
`;

  if (previousFeedback.length > 0) {
    prompt += `
### Previous Validation Feedback
This story has been previously validated and returned for revision.
Previous feedback:
${previousFeedback.join('\n')}

Please ensure all previous issues have been addressed.
`;
  }

  prompt += `
### Validation Instructions
Evaluate the completed work against the acceptance criteria and provide:
1. Whether each acceptance criterion is met (with evidence)
2. Any bugs or issues found
3. Recommendations for improvement
4. Overall outcome: approved, needs_revision, or rejected

Respond in JSON format:
\`\`\`json
{
  "outcome": "approved" | "needs_revision" | "rejected",
  "commitVerified": true | false,
  "testsPass": true | false | null,
  "acceptanceCriteriaMet": [
    { "criterion": "...", "met": true/false, "evidence": "..." }
  ],
  "bugList": ["bug1", "bug2"],
  "recommendations": ["rec1", "rec2"]
}
\`\`\`
`;

  return prompt;
}

/**
 * Parse the validation response from Claude
 */
export function parseValidationResponse(response: string): ValidationResult | null {
  try {
    // Extract JSON from the response
    const jsonMatch = response.match(/```json\n?([\s\S]*?)\n?```/);
    if (jsonMatch && jsonMatch[1]) {
      return JSON.parse(jsonMatch[1]) as ValidationResult;
    }

    // Try to parse directly if no code block
    const directJson = response.match(/\{[\s\S]*"outcome"[\s\S]*\}/);
    if (directJson && directJson[0]) {
      return JSON.parse(directJson[0]) as ValidationResult;
    }

    return null;
  } catch (error) {
    logger.error('[PMValidation] Failed to parse validation response', {
      error: error instanceof Error ? error.message : String(error),
    });
    return null;
  }
}

/**
 * Build a PM prompt that includes system warnings context
 * This helps the PM agent understand the current system state
 * and make informed decisions about what to prioritize
 */
export function buildPmPromptWithWarnings(
  story: Story,
  run: Run,
  runLogs: string,
  warnings: SystemWarning[]
): string {
  const basePrompt = buildValidationPrompt(story, run, runLogs);
  const warningsContext = buildWarningsPromptContext(warnings);

  return `${warningsContext}

---

${basePrompt}

### Additional PM Guidance
Based on the system warnings above, consider:
1. If credentials are expiring/expired, prioritize completing in-progress work before credentials become invalid
2. If there are blocked stories, review if they can be unblocked or need manual intervention
3. If runs are stuck, the system will auto-recover, but consider if patterns indicate a larger issue
4. For any critical warnings, ensure the validation feedback mentions them if relevant to the story
`;
}

/**
 * Build a PM system assessment prompt
 * Used for periodic system health review by PM agent
 */
export function buildSystemAssessmentPrompt(warnings: SystemWarning[]): string {
  const warningsContext = buildWarningsPromptContext(warnings);

  return `## System Health Assessment Request

${warningsContext}

### Assessment Instructions
As the PM agent, review the current system status and warnings above.

For each warning, determine:
1. **Priority**: How urgent is this issue? (P0-Critical, P1-High, P2-Medium, P3-Low)
2. **Impact**: What projects/stories are affected?
3. **Action Required**: Who needs to act (user, system, developer)?
4. **Recommendations**: What should be done to resolve this?

Respond in JSON format:
\`\`\`json
{
  "overallHealthScore": 0-100,
  "immediateActions": [
    {
      "warningId": "...",
      "priority": "P0" | "P1" | "P2" | "P3",
      "action": "...",
      "owner": "user" | "system" | "developer",
      "reasoning": "..."
    }
  ],
  "recommendations": [
    "General recommendation 1",
    "General recommendation 2"
  ],
  "projectsAtRisk": [
    { "projectId": "...", "risk": "...", "mitigation": "..." }
  ]
}
\`\`\`
`;
}

/**
 * PM Assessment result
 */
export interface PmSystemAssessment {
  overallHealthScore: number;
  immediateActions: {
    warningId: string;
    priority: 'P0' | 'P1' | 'P2' | 'P3';
    action: string;
    owner: 'user' | 'system' | 'developer';
    reasoning: string;
  }[];
  recommendations: string[];
  projectsAtRisk: {
    projectId: string;
    risk: string;
    mitigation: string;
  }[];
}

/**
 * Parse PM system assessment response
 */
export function parsePmAssessmentResponse(response: string): PmSystemAssessment | null {
  try {
    const jsonMatch = response.match(/```json\n?([\s\S]*?)\n?```/);
    if (jsonMatch && jsonMatch[1]) {
      return JSON.parse(jsonMatch[1]) as PmSystemAssessment;
    }

    const directJson = response.match(/\{[\s\S]*"overallHealthScore"[\s\S]*\}/);
    if (directJson && directJson[0]) {
      return JSON.parse(directJson[0]) as PmSystemAssessment;
    }

    return null;
  } catch (error) {
    logger.error('[PMValidation] Failed to parse PM assessment response', {
      error: error instanceof Error ? error.message : String(error),
    });
    return null;
  }
}
