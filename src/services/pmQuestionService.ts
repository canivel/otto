/**
 * PM Question Service
 * Handles PM agent questions to users, including Claude-powered question generation
 * from PRD analysis and auto-saving secrets from answers
 */

import { spawn } from 'child_process';
import { getDb } from '../db/index.js';
import { pmQuestions, stories, type PmQuestion } from '../db/schema/index.js';
import { eq, and } from 'drizzle-orm';
import {
  encryptSecretValue,
} from './deploymentSecretsService.js';
import { setProjectSecret } from './projectSecretsService.js';
import { getOAuthToken } from './claudeAuthService.js';

/**
 * Data for creating a question
 */
export interface CreateQuestionData {
  projectId: string;
  prdId?: string;
  storyId?: string;
  question: string;
  questionType: 'secret' | 'config' | 'clarification' | 'approval';
  context?: string;
  secretKey?: string;
  isBlocking?: boolean;
  priority?: number;
  createdBy?: string;
}

/**
 * Create a question for the user
 */
export async function createQuestion(data: CreateQuestionData): Promise<PmQuestion> {
  const db = getDb();

  const result = await db
    .insert(pmQuestions)
    .values({
      projectId: data.projectId,
      prdId: data.prdId ?? null,
      storyId: data.storyId ?? null,
      question: data.question,
      questionType: data.questionType,
      context: data.context ?? null,
      secretKey: data.secretKey ?? null,
      isBlocking: data.isBlocking ?? false,
      priority: data.priority ?? 50,
      createdBy: data.createdBy ?? 'pm_agent',
    })
    .returning();

  const question = result[0];
  if (!question) throw new Error('Failed to create question');
  return question;
}

/**
 * Answer a question. If it's a secret type, encrypts the answer and auto-saves as project secret.
 */
export async function answerQuestion(
  questionId: string,
  answer: string
): Promise<PmQuestion> {
  const db = getDb();

  // Get the question first
  const [question] = await db
    .select()
    .from(pmQuestions)
    .where(eq(pmQuestions.id, questionId))
    .limit(1);

  if (!question) throw new Error('Question not found');
  if (question.status === 'answered') throw new Error('Question already answered');

  let answerValue = answer;
  let answerIv: string | null = null;
  let answerTag: string | null = null;

  // Encrypt answer if it's a secret type
  if (question.questionType === 'secret') {
    const encrypted = encryptSecretValue(answer);
    answerValue = encrypted.encrypted;
    answerIv = encrypted.iv;
    answerTag = encrypted.tag;

    // Auto-save as project secret
    if (question.secretKey) {
      await setProjectSecret(
        question.projectId,
        question.secretKey,
        answer,
        question.context ?? undefined,
        true,
        'pm_agent'
      );
    }
  }

  const [updated] = await db
    .update(pmQuestions)
    .set({
      answer: answerValue,
      answerEncryptionIv: answerIv,
      answerEncryptionTag: answerTag,
      status: 'answered',
      answeredAt: new Date(),
      updatedAt: new Date(),
    })
    .where(eq(pmQuestions.id, questionId))
    .returning();

  if (!updated) throw new Error('Failed to update question');

  // Auto-unblock: if this was a blocking question linked to a blocked story, unblock it
  if (question.isBlocking && question.storyId) {
    try {
      const [linkedStory] = await db
        .select({ id: stories.id, status: stories.status })
        .from(stories)
        .where(eq(stories.id, question.storyId))
        .limit(1);

      if (linkedStory?.status === 'blocked') {
        // Check if there are other pending blocking questions for this story
        const otherBlocking = await db
          .select({ id: pmQuestions.id })
          .from(pmQuestions)
          .where(
            and(
              eq(pmQuestions.storyId, question.storyId),
              eq(pmQuestions.isBlocking, true),
              eq(pmQuestions.status, 'pending')
            )
          )
          .limit(1);

        if (otherBlocking.length === 0) {
          // No more pending blocking questions — unblock the story
          await db
            .update(stories)
            .set({
              status: 'open',
              validationFailures: 0,
            })
            .where(eq(stories.id, question.storyId));

          console.log(`[PmQuestionService] Auto-unblocked story ${question.storyId} after blocking question answered`);
        }
      }
    } catch (unblockErr) {
      console.warn('[PmQuestionService] Failed to auto-unblock story:', unblockErr);
    }
  }

  return updated;
}

/**
 * Skip a non-blocking question
 */
export async function skipQuestion(questionId: string): Promise<PmQuestion> {
  const db = getDb();

  const [question] = await db
    .select()
    .from(pmQuestions)
    .where(eq(pmQuestions.id, questionId))
    .limit(1);

  if (!question) throw new Error('Question not found');
  if (question.isBlocking) throw new Error('Cannot skip a blocking question');

  const [updated] = await db
    .update(pmQuestions)
    .set({
      status: 'skipped',
      updatedAt: new Date(),
    })
    .where(eq(pmQuestions.id, questionId))
    .returning();

  if (!updated) throw new Error('Failed to skip question');
  return updated;
}

/**
 * Get pending questions for a project
 */
export async function getPendingQuestions(projectId: string): Promise<PmQuestion[]> {
  const db = getDb();

  return db
    .select()
    .from(pmQuestions)
    .where(
      and(
        eq(pmQuestions.projectId, projectId),
        eq(pmQuestions.status, 'pending')
      )
    )
    .orderBy(pmQuestions.priority);
}

/**
 * Get all questions for a project, optionally filtered by status
 */
export async function getProjectQuestions(
  projectId: string,
  status?: string
): Promise<PmQuestion[]> {
  const db = getDb();

  const conditions = [eq(pmQuestions.projectId, projectId)];
  if (status) {
    conditions.push(eq(pmQuestions.status, status as PmQuestion['status']));
  }

  const questions = await db
    .select()
    .from(pmQuestions)
    .where(and(...conditions))
    .orderBy(pmQuestions.priority);

  // Decrypt secret answers for display (mask them)
  return questions.map((q) => {
    if (q.questionType === 'secret' && q.answer && q.answerEncryptionIv) {
      // Return masked value for secrets
      return { ...q, answer: '••••••••' };
    }
    return q;
  });
}

/**
 * Get blocking questions for a project
 */
export async function getBlockingQuestions(projectId: string): Promise<PmQuestion[]> {
  const db = getDb();

  return db
    .select()
    .from(pmQuestions)
    .where(
      and(
        eq(pmQuestions.projectId, projectId),
        eq(pmQuestions.isBlocking, true),
        eq(pmQuestions.status, 'pending')
      )
    );
}

/**
 * Check if a project has unanswered blocking questions
 */
export async function hasBlockingQuestions(projectId: string): Promise<boolean> {
  const blocking = await getBlockingQuestions(projectId);
  return blocking.length > 0;
}

/**
 * Generated question from Claude analysis
 */
interface GeneratedQuestion {
  question: string;
  questionType: 'secret' | 'config' | 'clarification';
  context: string;
  secretKey?: string;
  isBlocking: boolean;
  priority: number;
}

/**
 * Call Claude CLI to analyze content and generate questions
 */
async function callClaudeForQuestions(
  prompt: string,
  orgId: string
): Promise<GeneratedQuestion[]> {
  const oauthToken = await getOAuthToken(orgId);
  if (!oauthToken) {
    console.warn('[PmQuestionService] No OAuth token available, skipping question generation');
    return [];
  }

  return new Promise((resolve, reject) => {
    let stdout = '';
    let stderr = '';

    const env: Record<string, string | undefined> = {
      PATH: process.env.PATH,
      HOME: process.env.HOME,
      USERPROFILE: process.env.USERPROFILE,
      APPDATA: process.env.APPDATA,
      LOCALAPPDATA: process.env.LOCALAPPDATA,
      TEMP: process.env.TEMP,
      TMP: process.env.TMP,
      NO_COLOR: '1',
      FORCE_COLOR: '0',
      CLAUDE_CODE_OAUTH_TOKEN: oauthToken,
    };

    const child = spawn('claude', ['--print'], {
      stdio: ['pipe', 'pipe', 'pipe'],
      shell: true,
      env,
    });

    if (child.stdin) {
      child.stdin.write(prompt);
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
        console.error('[PmQuestionService] Claude CLI failed:', stderr);
        resolve([]); // Don't fail PRD creation if question generation fails
        return;
      }

      try {
        const jsonMatch = stdout.match(/\[[\s\S]*\]/);
        if (!jsonMatch) {
          console.warn('[PmQuestionService] No JSON array found in Claude response');
          resolve([]);
          return;
        }

        const questions = JSON.parse(jsonMatch[0]) as GeneratedQuestion[];
        resolve(questions);
      } catch (parseError) {
        console.warn('[PmQuestionService] Failed to parse questions response:', parseError);
        resolve([]);
      }
    });

    // Timeout after 2 minutes
    const timeout = setTimeout(() => {
      child.kill('SIGTERM');
      resolve([]); // Don't block on timeout
    }, 2 * 60 * 1000);

    child.on('close', () => {
      clearTimeout(timeout);
    });
  });
}

/**
 * Generate questions for a PRD using Claude analysis
 */
export async function generateQuestionsForPrd(
  projectId: string,
  prdId: string,
  prdContent: Record<string, unknown>,
  orgId: string
): Promise<PmQuestion[]> {
  const projectName = (prdContent.project as string) ?? 'Unknown Project';
  const overview = (prdContent.overview as string) ?? '';
  const stack = prdContent.stack ?? {};
  const stories = (prdContent.stories as Array<{ title: string; description?: string }>) ?? [];
  const deployment = prdContent.deployment ?? {};

  const prompt = `Analyze this PRD for a "${projectName}" project and identify ALL information the development team will need that isn't provided.

PROJECT OVERVIEW:
${overview}

TECHNOLOGY STACK:
${JSON.stringify(stack, null, 2)}

STORIES (${stories.length} total):
${stories.map((s) => `- ${s.title}: ${s.description ?? ''}`).join('\n')}

DEPLOYMENT CONFIG:
${JSON.stringify(deployment, null, 2)}

You MUST thoroughly scan EVERY story title and description for references to:
- External APIs (weather, geocoding, maps, places, payment, auth, email, SMS, etc.)
- Third-party SDKs or services (Firebase, Stripe, Twilio, SendGrid, etc.)
- Databases or data stores beyond what's in the technology stack
- Authentication/OAuth providers (Google, GitHub, Auth0, etc.)

For EACH external dependency found in ANY story, create a separate "secret" type question asking for the API key or credentials.

Categories of questions to generate:

1. **API keys and service credentials** (type: "secret", isBlocking: true)
   - One question per external API or service referenced in ANY story
   - Suggest an environment variable name (e.g., OPENWEATHER_API_KEY, GOOGLE_MAPS_API_KEY)
   - If the same API provider offers multiple services (e.g., OpenWeatherMap has weather AND geocoding), one key covers both - don't duplicate

2. **Deployment target** (type: "config", isBlocking: true if no deployment provider configured)
   - If deployment config is empty or missing a provider, ask which platform to deploy to
   - Ask about deployment regions or domain names if not specified

3. **Configuration choices** (type: "config", isBlocking: false)
   - Settings that need user input (default units, themes, locales, etc.)

4. **Ambiguous requirements** (type: "clarification", isBlocking: false)
   - Unclear or contradictory requirements in the PRD

IMPORTANT: Return ONLY a valid JSON array. No markdown, no explanations.

Example format:
[
  {
    "question": "What is your OpenWeatherMap API key for weather data and geocoding?",
    "questionType": "secret",
    "context": "Stories reference weather data and city search. OpenWeatherMap provides both weather and geocoding APIs under one key.",
    "secretKey": "OPENWEATHER_API_KEY",
    "isBlocking": true,
    "priority": 90
  },
  {
    "question": "What Google Maps API key should we use for places autocomplete?",
    "questionType": "secret",
    "context": "Story US-009 references city search with autocomplete, which requires Google Maps Places API.",
    "secretKey": "GOOGLE_MAPS_API_KEY",
    "isBlocking": true,
    "priority": 90
  },
  {
    "question": "Which deployment platform should we use (Vercel, Railway, AWS, etc.)?",
    "questionType": "config",
    "context": "No deployment provider is configured yet. We need to know where to deploy so environment variables can be set up.",
    "isBlocking": true,
    "priority": 95
  },
  {
    "question": "Should the dashboard default to Celsius or Fahrenheit?",
    "questionType": "config",
    "context": "The PRD mentions temperature display but doesn't specify the default unit.",
    "isBlocking": false,
    "priority": 30
  }
]

If no questions are needed, return an empty array: []`;

  const generatedQuestions = await callClaudeForQuestions(prompt, orgId);

  // Store generated questions
  const createdQuestions: PmQuestion[] = [];
  for (const q of generatedQuestions) {
    try {
      const questionData: CreateQuestionData = {
        projectId,
        prdId,
        question: q.question,
        questionType: q.questionType,
        context: q.context,
        isBlocking: q.isBlocking,
        priority: q.priority,
        createdBy: 'pm_agent',
      };
      if (q.secretKey) {
        questionData.secretKey = q.secretKey;
      }
      const created = await createQuestion(questionData);
      createdQuestions.push(created);
    } catch (error) {
      console.warn('[PmQuestionService] Failed to create question:', error);
    }
  }

  console.log(
    `[PmQuestionService] Generated ${createdQuestions.length} questions for PRD ${prdId} ` +
    `(${createdQuestions.filter((q) => q.isBlocking).length} blocking)`
  );

  return createdQuestions;
}

/**
 * Generate questions for a bug report
 */
export async function generateQuestionsForBug(
  projectId: string,
  storyId: string,
  bugTitle: string,
  bugDescription: string,
  orgId: string
): Promise<PmQuestion[]> {
  const prompt = `A user reported a bug in the project. Analyze the bug report and identify any information needed to fix it.

BUG TITLE: ${bugTitle}
BUG DESCRIPTION: ${bugDescription}

Identify any missing information needed:
1. API keys or credentials needed to reproduce (type: "secret", isBlocking: true)
2. Configuration details needed (type: "config", isBlocking: false)
3. Missing reproduction steps or clarifications (type: "clarification", isBlocking: false)

IMPORTANT: Return ONLY a valid JSON array. No markdown, no explanations.
If no questions are needed, return: []`;

  const generatedQuestions = await callClaudeForQuestions(prompt, orgId);

  const createdQuestions: PmQuestion[] = [];
  for (const q of generatedQuestions) {
    try {
      const questionData: CreateQuestionData = {
        projectId,
        storyId,
        question: q.question,
        questionType: q.questionType,
        context: q.context,
        isBlocking: q.isBlocking,
        priority: q.priority,
        createdBy: 'pm_agent',
      };
      if (q.secretKey) {
        questionData.secretKey = q.secretKey;
      }
      const created = await createQuestion(questionData);
      createdQuestions.push(created);
    } catch (error) {
      console.warn('[PmQuestionService] Failed to create bug question:', error);
    }
  }

  return createdQuestions;
}
