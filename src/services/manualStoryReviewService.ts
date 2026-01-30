/**
 * Manual Story Review Service
 * Uses Claude Code SDK (not API) to review and improve manual stories
 */

import { spawn } from 'child_process';
import { getDb } from '../db/index.js';
import { stories, prds } from '../db/schema/index.js';
import { eq } from 'drizzle-orm';
import { suggestPriority } from './storyPriorityService.js';
import logger from '../utils/logger.js';

interface ReviewResult {
  improved: boolean;
  newTitle?: string;
  newDescription?: string;
  acceptanceCriteria?: string[];
  suggestedPriority?: number;
  reasoning?: string;
}

/**
 * Use Claude Code SDK to review and improve a manual story
 */
export async function reviewManualStory(storyId: string): Promise<ReviewResult> {
  const db = getDb();

  // Get the story
  const [story] = await db
    .select()
    .from(stories)
    .where(eq(stories.id, storyId))
    .limit(1);

  if (!story) {
    throw new Error('Story not found');
  }

  // Build prompt for Claude Code SDK
  const prompt = `You are a Product Manager reviewing a user story.

User Story:
Title: ${story.title}
Description: ${story.description || 'No description provided'}

Task: Review this story and improve it if needed. Provide:
1. An improved title (if the current one needs improvement)
2. A clear, detailed description (if missing or unclear)
3. Acceptance criteria (3-5 specific, testable criteria)
4. Priority assessment (0-100):
   - 100 = Critical (security, production bugs, blockers)
   - 75 = High (important features, bugs affecting users)
   - 50 = Normal (standard features)
   - 25 = Low (nice-to-haves, cleanup, tech debt)

Format your response as JSON:
{
  "improved": true/false,
  "newTitle": "improved title" or null,
  "newDescription": "improved description" or null,
  "acceptanceCriteria": ["criterion 1", "criterion 2", ...],
  "suggestedPriority": number,
  "reasoning": "brief explanation"
}`;

  try {
    // Call Claude Code SDK
    const result = await callClaudeCodeSDK(prompt);
    return result;
  } catch (error) {
    logger.error('[ManualStoryReview] Failed to review story', {
      storyId: story.id,
      error: error instanceof Error ? error.message : 'Unknown error',
    });

    // Fallback to keyword-based priority
    return {
      improved: false,
      suggestedPriority: suggestPriority(story),
      reasoning: 'Claude Code SDK unavailable, using keyword-based priority',
    };
  }
}

/**
 * Call Claude Code SDK to get a response
 */
function callClaudeCodeSDK(prompt: string): Promise<ReviewResult> {
  return new Promise((resolve, reject) => {
    const claude = spawn('claude', ['--no-input'], {
      stdio: ['pipe', 'pipe', 'pipe'],
      shell: true,
    });

    let stdout = '';
    let stderr = '';

    claude.stdout.on('data', (data) => {
      stdout += data.toString();
    });

    claude.stderr.on('data', (data) => {
      stderr += data.toString();
    });

    claude.on('error', (error) => {
      reject(new Error(`Failed to spawn claude CLI: ${error.message}`));
    });

    claude.on('close', (code) => {
      if (code !== 0) {
        reject(new Error(`Claude CLI exited with code ${code}: ${stderr}`));
        return;
      }

      try {
        // Extract JSON from response
        const jsonMatch = stdout.match(/\{[\s\S]*\}/);
        if (!jsonMatch) {
          reject(new Error('No JSON found in Claude response'));
          return;
        }

        const result = JSON.parse(jsonMatch[0]) as ReviewResult;
        resolve(result);
      } catch (error) {
        reject(new Error(`Failed to parse Claude response: ${error}`));
      }
    });

    // Send prompt to Claude
    claude.stdin.write(prompt);
    claude.stdin.end();

    // Timeout after 30 seconds
    setTimeout(() => {
      claude.kill();
      reject(new Error('Claude Code SDK timeout'));
    }, 30000);
  });
}

/**
 * Apply review improvements to a story
 */
export async function applyReviewImprovements(
  storyId: string,
  review: ReviewResult
): Promise<void> {
  const db = getDb();

  if (!review.improved) {
    logger.info('[ManualStoryReview] No improvements needed', { storyId });
    return;
  }

  const updates: any = {};

  if (review.newTitle) {
    updates.title = review.newTitle;
  }

  if (review.newDescription) {
    updates.description = review.newDescription;
  }

  if (review.acceptanceCriteria && review.acceptanceCriteria.length > 0) {
    updates.acceptanceCriteria = review.acceptanceCriteria;
  }

  if (review.suggestedPriority !== undefined) {
    updates.priority = review.suggestedPriority;
  }

  if (Object.keys(updates).length > 0) {
    await db
      .update(stories)
      .set(updates)
      .where(eq(stories.id, storyId));

    logger.info('[ManualStoryReview] Story improved', {
      storyId,
      changes: Object.keys(updates),
      reasoning: review.reasoning,
    });
  }
}

/**
 * Review and improve a manual story immediately after creation
 */
export async function reviewAndImproveStory(storyId: string): Promise<void> {
  try {
    logger.info('[ManualStoryReview] Starting review', { storyId });

    const review = await reviewManualStory(storyId);
    await applyReviewImprovements(storyId, review);

    logger.info('[ManualStoryReview] Review complete', {
      storyId,
      improved: review.improved,
    });
  } catch (error) {
    logger.error('[ManualStoryReview] Review failed', {
      storyId,
      error: error instanceof Error ? error.message : 'Unknown error',
    });
    // Don't throw - story is still valid even if review fails
  }
}
