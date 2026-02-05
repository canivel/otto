/**
 * Bug Triage Service
 * Handles bug submission, PM agent triage via Claude, and story creation from bugs
 */

import { spawn } from 'child_process';
import { getDb } from '../db/index.js';
import { bugReports, stories, prds, type BugReport } from '../db/schema/index.js';
import { eq, and, desc } from 'drizzle-orm';
import { getOAuthToken } from './claudeAuthService.js';
import { generateQuestionsForBug } from './pmQuestionService.js';

/**
 * Data for submitting a bug
 */
export interface SubmitBugData {
  projectId: string;
  title: string;
  description: string;
  errorLogs?: string;
  reproSteps?: string;
}

/**
 * Triage result from Claude
 */
interface TriageResult {
  severity: 'critical' | 'high' | 'medium' | 'low';
  priority: number;
  analysis: string;
  suggestedStoryTitle: string;
  suggestedStoryDescription: string;
  acceptanceCriteria: string[];
  needsMoreInfo: boolean;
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
 * Triage a bug using Claude PM analysis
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

  // Call Claude for triage
  const triageResult = await callClaudeForTriage(bug, orgId);

  if (!triageResult) {
    // Claude triage failed — mark as triaged with defaults
    const [updated] = await db
      .update(bugReports)
      .set({
        status: 'triaged',
        severity: 'medium',
        priority: 50,
        pmAnalysis: 'Automatic triage failed. Manual review needed.',
        updatedAt: new Date(),
      })
      .where(eq(bugReports.id, bugId))
      .returning();

    return updated ?? bug;
  }

  // Update bug with triage results
  const [updated] = await db
    .update(bugReports)
    .set({
      status: 'triaged',
      severity: triageResult.severity,
      priority: triageResult.priority,
      pmAnalysis: triageResult.analysis,
      updatedAt: new Date(),
    })
    .where(eq(bugReports.id, bugId))
    .returning();

  // If PM needs more info, generate questions
  if (triageResult.needsMoreInfo) {
    try {
      await generateQuestionsForBug(
        bug.projectId,
        bugId,
        bug.title,
        bug.description,
        orgId
      );
    } catch (error) {
      console.warn('[BugTriageService] Failed to generate questions for bug:', error);
    }
  }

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
 * Call Claude CLI to triage a bug
 */
async function callClaudeForTriage(
  bug: BugReport,
  orgId: string
): Promise<TriageResult | null> {
  const oauthToken = await getOAuthToken(orgId);
  if (!oauthToken) {
    console.warn('[BugTriageService] No OAuth token, skipping Claude triage');
    return null;
  }

  const prompt = `You are a PM agent triaging a bug report. Analyze this bug and provide a structured assessment.

BUG TITLE: ${bug.title}
BUG DESCRIPTION: ${bug.description}
${bug.errorLogs ? `ERROR LOGS:\n${bug.errorLogs}` : ''}
${bug.reproSteps ? `REPRODUCTION STEPS: ${bug.reproSteps}` : ''}

Provide your triage assessment as a JSON object with these fields:
- severity: "critical" | "high" | "medium" | "low"
  - critical: System crash, data loss, security vulnerability
  - high: Major feature broken, affects many users
  - medium: Feature partially broken, has workaround
  - low: Cosmetic issue, minor inconvenience
- priority: 0-100 (higher = more urgent)
- analysis: Your brief assessment of the root cause and impact
- suggestedStoryTitle: A clear story title for the fix
- suggestedStoryDescription: Detailed description for the developer
- acceptanceCriteria: Array of strings defining what "fixed" means
- needsMoreInfo: boolean - true if you need more information from the user

IMPORTANT: Return ONLY valid JSON. No markdown, no explanations.`;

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

    child.on('error', () => resolve(null));

    child.on('close', (code) => {
      if (code !== 0) {
        resolve(null);
        return;
      }

      try {
        const jsonMatch = stdout.match(/\{[\s\S]*\}/);
        if (!jsonMatch) {
          resolve(null);
          return;
        }
        const result = JSON.parse(jsonMatch[0]) as TriageResult;
        resolve(result);
      } catch {
        resolve(null);
      }
    });

    // Timeout after 2 minutes
    const timeout = setTimeout(() => {
      child.kill('SIGTERM');
      resolve(null);
    }, 2 * 60 * 1000);

    child.on('close', () => clearTimeout(timeout));
  });
}
