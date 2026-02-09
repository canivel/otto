/**
 * Bug Triage Service
 * Handles bug submission, PM agent triage via Claude, and story creation from bugs
 */

import { spawn } from 'child_process';
import { getDb } from '../db/index.js';
import { bugReports, stories, prds, pmQuestions, type BugReport } from '../db/schema/index.js';
import { eq, and, desc, isNull } from 'drizzle-orm';
import { getOAuthToken } from './claudeAuthService.js';
import { createQuestion } from './pmQuestionService.js';

/**
 * Data for submitting a bug
 */
export interface SubmitBugData {
  projectId: string;
  title: string;
  description: string;
  errorLogs?: string;
  reproSteps?: string;
  /** User-specified severity (can be overridden by PM triage) */
  severity?: 'critical' | 'high' | 'medium' | 'low';
}

/**
 * Result of submit and process flow
 */
export interface SubmitAndProcessResult {
  bug: BugReport;
  story?: {
    id: string;
    storyId: string;
    title: string;
    priority: number;
  } | undefined;
  triaged: boolean;
  storyCreated: boolean;
}

/**
 * User input that Claude identified as needed
 */
interface UserInputNeeded {
  type: 'secret' | 'config' | 'clarification';
  question: string;
  context: string;
  secretKey?: string;
  isBlocking?: boolean;
  priority?: number;
}

/**
 * Smart triage result from Claude CLI
 * Includes both analysis AND what info Claude needs from users
 */
interface SmartTriageResult {
  severity: 'critical' | 'high' | 'medium' | 'low';
  priority: number;
  analysis: string;
  recommendedFix?: string;
  suggestedStoryTitle: string;
  suggestedStoryDescription: string;
  acceptanceCriteria: string[];
  /** Info Claude determined it needs from the user to resolve this */
  userInputNeeded?: UserInputNeeded[];
}

/**
 * Submit a new bug report
 */
export async function submitBug(data: SubmitBugData): Promise<BugReport> {
  const db = getDb();

  const result = await db
    .insert(bugReports)
    .values({
      projectId: data.projectId,
      title: data.title,
      description: data.description,
      errorLogs: data.errorLogs ?? null,
      reproSteps: data.reproSteps ?? null,
    })
    .returning();

  const bug = result[0];
  if (!bug) throw new Error('Failed to create bug report');
  return bug;
}

/**
 * Get bug reports for a project
 */
export async function getBugReports(
  projectId: string,
  status?: string
): Promise<BugReport[]> {
  const db = getDb();

  const conditions = [eq(bugReports.projectId, projectId)];
  if (status) {
    conditions.push(eq(bugReports.status, status as BugReport['status']));
  }

  return db
    .select()
    .from(bugReports)
    .where(and(...conditions))
    .orderBy(desc(bugReports.createdAt));
}

/**
 * Get a single bug report
 */
export async function getBugReport(bugId: string): Promise<BugReport | null> {
  const db = getDb();

  const [result] = await db
    .select()
    .from(bugReports)
    .where(eq(bugReports.id, bugId))
    .limit(1);

  return result ?? null;
}

/**
 * Triage a bug using Claude PM analysis via Claude CLI
 *
 * Uses Claude Code credentials (OAuth) to analyze the bug intelligently.
 * Claude determines both the severity/priority AND what information
 * is needed from users (API keys, config, clarification).
 */
export async function triageBug(bugId: string, orgId: string): Promise<BugReport> {
  const db = getDb();

  // Get the bug
  const bug = await getBugReport(bugId);
  if (!bug) throw new Error('Bug report not found');

  // Mark as triaging
  await db
    .update(bugReports)
    .set({ status: 'triaging', updatedAt: new Date() })
    .where(eq(bugReports.id, bugId));

  console.log(`[BugTriageService] Analyzing bug ${bugId} via Claude CLI`);
  const triageResult = await callClaudeForSmartTriage(bug, orgId);

  if (!triageResult) {
    // Claude triage failed — create a config question so the user knows
    try {
      await createQuestion({
        projectId: bug.projectId,
        question: 'Claude Code credentials are missing or expired — PM triage cannot run. Please reconnect your Claude Code OAuth token in Settings.',
        questionType: 'config',
        context: `Automatic triage failed for bug "${bug.title}". Without valid credentials, the PM Agent cannot analyze bugs or detect required API keys.`,
        isBlocking: true,
        priority: 95,
        createdBy: 'pm_agent',
      });
    } catch (qErr) {
      // Question may already exist, that's fine
      console.warn('[BugTriageService] Failed to create triage failure question:', qErr);
    }

    // Mark as triaged with defaults
    const [updated] = await db
      .update(bugReports)
      .set({
        status: 'triaged',
        severity: 'medium',
        priority: 50,
        pmAnalysis: 'Automatic triage failed — Claude Code credentials missing or expired. Reconnect in Settings.',
        updatedAt: new Date(),
      })
      .where(eq(bugReports.id, bugId))
      .returning();

    return updated ?? bug;
  }

  // Create any questions Claude identified as needed from the user
  let questionsCreated = 0;
  if (triageResult.userInputNeeded && triageResult.userInputNeeded.length > 0) {
    for (const input of triageResult.userInputNeeded) {
      try {
        const questionData: Parameters<typeof createQuestion>[0] = {
          projectId: bug.projectId,
          question: input.question,
          questionType: input.type as 'secret' | 'config' | 'clarification',
          context: input.context,
          isBlocking: input.isBlocking ?? false,
          priority: input.priority ?? 80,
          createdBy: 'pm_agent',
        };
        // Only add optional properties if they have values
        if (bug.storyId) questionData.storyId = bug.storyId;
        if (input.secretKey) questionData.secretKey = input.secretKey;

        await createQuestion(questionData);
        questionsCreated++;
      } catch (err) {
        console.warn('[BugTriageService] Failed to create question:', err);
      }
    }
    console.log(`[BugTriageService] Created ${questionsCreated} questions from bug analysis`);
  }

  // Build analysis text
  let analysisText = triageResult.analysis;
  if (triageResult.recommendedFix) {
    analysisText += `\n\nRecommended fix: ${triageResult.recommendedFix}`;
  }
  if (questionsCreated > 0) {
    analysisText += `\n\n[PM Agent requested ${questionsCreated} user input(s) to resolve this issue]`;
  }

  // Update bug with triage results
  const [updated] = await db
    .update(bugReports)
    .set({
      status: 'triaged',
      severity: triageResult.severity,
      priority: triageResult.priority,
      pmAnalysis: analysisText,
      updatedAt: new Date(),
    })
    .where(eq(bugReports.id, bugId))
    .returning();

  console.log(
    `[BugTriageService] Triage complete: severity=${triageResult.severity}, ` +
    `priority=${triageResult.priority}, questionsCreated=${questionsCreated}`
  );

  return updated ?? bug;
}

/**
 * Create a story from a triaged bug report
 */
export async function createStoryFromBug(
  bugId: string
): Promise<{ bug: BugReport; storyId: string }> {
  const db = getDb();

  const bug = await getBugReport(bugId);
  if (!bug) throw new Error('Bug report not found');
  if (bug.status !== 'triaged') throw new Error('Bug must be triaged before creating a story');

  // Find the main PRD for this project to attach the story
  const [prd] = await db
    .select()
    .from(prds)
    .where(eq(prds.projectId, bug.projectId))
    .orderBy(desc(prds.version))
    .limit(1);

  if (!prd) throw new Error('No PRD found for this project');

  // Generate story ID
  const existingStories = await db
    .select({ storyId: stories.storyId })
    .from(stories)
    .where(eq(stories.prdId, prd.id));

  const bugStoryCount = existingStories.filter(s => s.storyId.startsWith('BUG-')).length;
  const storyId = `BUG-${String(bugStoryCount + 1).padStart(3, '0')}`;

  // Map severity to priority
  const priorityMap: Record<string, number> = {
    critical: 95,
    high: 80,
    medium: 50,
    low: 20,
  };

  const storyTitle = `[Bug] ${bug.title}`;
  const storyDescription = [
    bug.pmAnalysis ? `**PM Analysis:** ${bug.pmAnalysis}` : '',
    '',
    `**Bug Description:** ${bug.description}`,
    bug.errorLogs ? `\n**Error Logs:**\n\`\`\`\n${bug.errorLogs}\n\`\`\`` : '',
    bug.reproSteps ? `\n**Reproduction Steps:** ${bug.reproSteps}` : '',
  ]
    .filter(Boolean)
    .join('\n');

  // Create the story
  const [newStory] = await db
    .insert(stories)
    .values({
      prdId: prd.id,
      storyId,
      title: storyTitle,
      description: storyDescription,
      status: 'open',
      priority: bug.priority ?? priorityMap[bug.severity] ?? 50,
      acceptanceCriteria: ['Fix the reported bug', 'Verify the fix resolves the issue', 'No regression in related functionality'],
    })
    .returning();

  if (!newStory) throw new Error('Failed to create story from bug');

  // Update bug with story reference
  const [updatedBug] = await db
    .update(bugReports)
    .set({
      status: 'story_created',
      storyId: newStory.id,
      updatedAt: new Date(),
    })
    .where(eq(bugReports.id, bugId))
    .returning();

  console.log(
    `[BugTriageService] Created story ${storyId} from bug ${bugId} ` +
    `(severity: ${bug.severity}, priority: ${bug.priority ?? priorityMap[bug.severity]})`
  );

  return { bug: updatedBug ?? bug, storyId: newStory.id };
}

/**
 * Submit and fully process a bug in one call
 * 1. Creates the bug report
 * 2. Runs PM triage via Claude
 * 3. Creates a story from the bug (if severity warrants)
 * 4. Returns everything for the orchestrator to pick up
 */
export async function submitAndProcessBug(
  data: SubmitBugData,
  orgId: string
): Promise<SubmitAndProcessResult> {
  // Step 1: Submit the bug
  const bug = await submitBug(data);

  console.log(
    `[BugTriageService] Bug ${bug.id} submitted: "${data.title}" ` +
    `(user severity: ${data.severity ?? 'not specified'})`
  );

  // Step 2: Triage via PM Agent
  let triaged = false;
  let triagedBug = bug;

  try {
    triagedBug = await triageBug(bug.id, orgId);
    triaged = true;
    console.log(
      `[BugTriageService] Bug ${bug.id} triaged: severity=${triagedBug.severity}, priority=${triagedBug.priority}`
    );
  } catch (error) {
    console.warn('[BugTriageService] Triage failed, using defaults:', error);
    // Use user-provided severity if triage fails
    const db = getDb();
    const defaultPriority = data.severity
      ? { critical: 95, high: 80, medium: 50, low: 20 }[data.severity]
      : 50;

    const [updated] = await db
      .update(bugReports)
      .set({
        status: 'triaged',
        severity: data.severity ?? 'medium',
        priority: defaultPriority,
        pmAnalysis: 'Manual triage required - automatic triage unavailable.',
        updatedAt: new Date(),
      })
      .where(eq(bugReports.id, bug.id))
      .returning();

    triagedBug = updated ?? bug;
    triaged = true;
  }

  // Step 3: Auto-create story for critical/high severity bugs
  let storyCreated = false;
  let storyInfo: SubmitAndProcessResult['story'];

  const autoCreateThreshold: Array<BugReport['severity']> = ['critical', 'high'];
  if (triaged && autoCreateThreshold.includes(triagedBug.severity)) {
    try {
      const { storyId } = await createStoryFromBug(bug.id);

      // Fetch the created story to return details
      const db = getDb();
      const [createdStory] = await db
        .select()
        .from(stories)
        .where(eq(stories.id, storyId))
        .limit(1);

      if (createdStory) {
        storyInfo = {
          id: createdStory.id,
          storyId: createdStory.storyId,
          title: createdStory.title,
          priority: createdStory.priority,
        };
        storyCreated = true;

        // Link triage-created questions to the new story
        // (questions were created during triageBug() before the story existed)
        try {
          const linked = await db
            .update(pmQuestions)
            .set({ storyId: createdStory.id, updatedAt: new Date() })
            .where(
              and(
                eq(pmQuestions.projectId, bug.projectId),
                eq(pmQuestions.status, 'pending'),
                isNull(pmQuestions.storyId)
              )
            )
            .returning({ id: pmQuestions.id });
          if (linked.length > 0) {
            console.log(`[BugTriageService] Linked ${linked.length} triage questions to story ${createdStory.storyId}`);
          }
        } catch (linkErr) {
          console.warn('[BugTriageService] Failed to link questions to story:', linkErr);
        }

        console.log(
          `[BugTriageService] Auto-created story ${createdStory.storyId} from critical/high bug`
        );
      }
    } catch (error) {
      console.warn('[BugTriageService] Auto story creation failed:', error);
    }
  } else if (triaged) {
    console.log(
      `[BugTriageService] Bug ${bug.id} severity ${triagedBug.severity} below auto-create threshold`
    );
  }

  // Refresh bug status after all operations
  const finalBug = await getBugReport(bug.id);

  return {
    bug: finalBug ?? triagedBug,
    story: storyInfo,
    triaged,
    storyCreated,
  };
}

/**
 * Call Claude CLI to perform smart triage of a bug
 *
 * This uses Claude Code OAuth credentials to ask Claude to:
 * 1. Analyze the bug intelligently
 * 2. Determine severity and priority
 * 3. Identify what information is needed from the user (API keys, config, clarification)
 */
async function callClaudeForSmartTriage(
  bug: BugReport,
  orgId: string
): Promise<SmartTriageResult | null> {
  const oauthToken = await getOAuthToken(orgId);
  if (!oauthToken) {
    console.warn('[BugTriageService] No OAuth token, skipping Claude triage');
    return null;
  }

  const prompt = `You are a PM agent triaging a bug report. Analyze this bug thoroughly and provide a structured assessment.

BUG TITLE: ${bug.title}
BUG DESCRIPTION: ${bug.description}
${bug.errorLogs ? `ERROR LOGS:\n${bug.errorLogs}` : ''}
${bug.reproSteps ? `REPRODUCTION STEPS: ${bug.reproSteps}` : ''}

## Your Task

1. **Analyze the bug** - Determine the root cause based on the information provided
2. **Assess severity and priority** - How critical is this issue?
3. **Identify what's missing** - What information do you need from the user to fully resolve this?

## Important: User Input Detection

Look for signs that indicate the user needs to provide something:
- **API Keys/Secrets**: Error messages about authentication, 401/403 errors, "API key" mentions, missing credentials
- **Configuration**: Missing environment variables, unset options, config file issues
- **Clarification**: Ambiguous requirements, unclear expected behavior, missing reproduction details

If you identify that information is needed from the user, include it in the "userInputNeeded" array.

## Response Format

Return ONLY a valid JSON object with these fields:

{
  "severity": "critical" | "high" | "medium" | "low",
  "priority": 0-100,
  "analysis": "Your assessment of what's broken and why",
  "recommendedFix": "How to fix this issue",
  "suggestedStoryTitle": "Story title for the fix",
  "suggestedStoryDescription": "Detailed description for the developer",
  "acceptanceCriteria": ["Criterion 1", "Criterion 2"],
  "userInputNeeded": [
    {
      "type": "secret" | "config" | "clarification",
      "question": "The question to ask the user",
      "context": "Why this is needed",
      "secretKey": "ENV_VAR_NAME (only for secret type)",
      "isBlocking": true/false,
      "priority": 0-100
    }
  ]
}

Severity guidelines:
- critical: System crash, data loss, security vulnerability
- high: Major feature broken, affects many users
- medium: Feature partially broken, has workaround
- low: Cosmetic issue, minor inconvenience

userInputNeeded types:
- secret: API keys, tokens, passwords (isBlocking: true, provide secretKey)
- config: Settings, options, preferences (isBlocking: false usually)
- clarification: Missing info to understand the bug (isBlocking: false)

IMPORTANT: Return ONLY valid JSON. No markdown, no explanations outside the JSON.`;

  return new Promise((resolve) => {
    let stdout = '';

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

    let resolved = false;
    const safeResolve = (value: SmartTriageResult | null) => {
      if (!resolved) {
        resolved = true;
        clearTimeout(timeout);
        resolve(value);
      }
    };

    child.on('error', () => safeResolve(null));

    child.on('close', (code) => {
      if (code !== 0) {
        console.warn('[BugTriageService] Claude CLI exited with code', code);
        safeResolve(null);
        return;
      }

      try {
        const jsonMatch = stdout.match(/\{[\s\S]*\}/);
        if (!jsonMatch) {
          console.warn('[BugTriageService] No JSON found in Claude response');
          safeResolve(null);
          return;
        }
        const result = JSON.parse(jsonMatch[0]) as SmartTriageResult;
        safeResolve(result);
      } catch (err) {
        console.warn('[BugTriageService] Failed to parse Claude response:', err);
        safeResolve(null);
      }
    });

    // Timeout after 60 seconds (more time for thorough analysis)
    const timeout = setTimeout(() => {
      try {
        child.kill(); // No signal arg for Windows compatibility
      } catch {
        // Ignore kill errors
      }
      console.warn('[BugTriageService] Claude CLI timed out');
      safeResolve(null);
    }, 60 * 1000);
  });
}
