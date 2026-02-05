/**
 * Prompt service
 * Generates prompts for agent runs based on PRD, story, and project context
 */

import { eq, desc } from 'drizzle-orm';
import { getDb } from '../db/index.js';
import {
  projects,
  prds,
  stories,
  runs,
  type Project,
  type PRD,
  type Story,
  type Agent,
} from '../db/schema/index.js';
import { type PrdContent } from './prdService.js';
import { getContextForAgent } from './agentContextService.js';
import { selectAgentForStoryFromProject } from './projectAgentService.js';
import { getLatestRecommendations } from './agentEvaluationService.js';
import { getSkillsForRun, formatSkillsForPrompt } from './skillService.js';
import { scanStoryForDependencies, type StoryDependency } from './storyDependencyService.js';

/**
 * Context required for prompt generation
 */
export interface PromptContext {
  runId: string;
  projectId: string;
  storyId: string | null;
  orgId?: string;
  repoRoot?: string;
  iteration?: number;
  noCommit?: boolean;
}

/**
 * Generated prompt with metadata
 */
export interface GeneratedPrompt {
  prompt: string;
  metadata: {
    runId: string;
    storyId: string;
    storyTitle: string;
    projectName: string;
    qualityGates: string[];
    generatedAt: string;
  };
}

/**
 * Story block representation for the prompt
 */
interface StoryBlock {
  id: string;
  title: string;
  description: string | null;
  acceptanceCriteria: string[] | null;
  dependsOn: string[] | null;
  status: string;
}

/**
 * Recent run info for progress context
 */
interface RecentRunInfo {
  id: string;
  status: string;
  storyId: string | null;
  completedAt: Date | null;
  commitSha: string | null;
  errorMessage: string | null;
}

/**
 * Validation error for missing story data
 */
export class StoryValidationError extends Error {
  code = 'STORY_VALIDATION_ERROR';

  constructor(message: string) {
    super(message);
    this.name = 'StoryValidationError';
  }
}

/**
 * Get project by ID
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
 * Get current PRD for a project
 */
async function getCurrentPrd(projectId: string): Promise<PRD | null> {
  const db = getDb();
  const result = await db
    .select()
    .from(prds)
    .where(eq(prds.projectId, projectId))
    .orderBy(desc(prds.version))
    .limit(1);
  return result[0] ?? null;
}

/**
 * Get story by UUID
 */
async function getStoryByUuid(storyUuid: string): Promise<Story | null> {
  const db = getDb();
  const result = await db
    .select()
    .from(stories)
    .where(eq(stories.id, storyUuid))
    .limit(1);
  return result[0] ?? null;
}

/**
 * Get recent completed runs for a project (for progress context)
 */
async function getRecentRuns(
  projectId: string,
  limit: number = 5
): Promise<RecentRunInfo[]> {
  const db = getDb();
  const result = await db
    .select({
      id: runs.id,
      status: runs.status,
      storyId: runs.storyId,
      completedAt: runs.completedAt,
      commitSha: runs.commitSha,
      errorMessage: runs.errorMessage,
    })
    .from(runs)
    .where(eq(runs.projectId, projectId))
    .orderBy(desc(runs.completedAt))
    .limit(limit);
  return result;
}

/**
 * Format quality gates as markdown list
 */
function formatQualityGates(gates: string[]): string {
  if (gates.length === 0) {
    return '- npm run test\n- npm run lint\n- npm run typecheck\n- npm run build';
  }
  return gates.map((gate) => `- ${gate}`).join('\n');
}

/**
 * Format story block for the prompt
 */
function formatStoryBlock(story: StoryBlock, prdContent: PrdContent | null): string {
  const lines: string[] = [];

  // Find the story in PRD content for full details
  const prdStory = prdContent?.stories.find((s) => s.id === story.id);

  lines.push(`### ${story.id}: ${story.title}`);
  lines.push(`Status: ${story.status}`);

  if (story.dependsOn && story.dependsOn.length > 0) {
    lines.push(`Depends on: ${story.dependsOn.join(', ')}`);
  }

  lines.push('');

  if (story.description || prdStory?.description) {
    lines.push('Description:');
    lines.push(story.description || prdStory?.description || '');
    lines.push('');
  }

  lines.push('Acceptance Criteria:');
  const criteria = story.acceptanceCriteria ?? prdStory?.acceptanceCriteria ?? [];
  if (criteria.length > 0) {
    for (const criterion of criteria) {
      lines.push(`- [ ] ${criterion}`);
    }
  } else {
    lines.push('- No acceptance criteria defined');
  }

  return lines.join('\n');
}

/**
 * Format recent progress from previous runs
 */
function formatRecentProgress(recentRuns: RecentRunInfo[]): string {
  if (recentRuns.length === 0) {
    return 'No previous runs recorded.';
  }

  const lines: string[] = [];

  for (const run of recentRuns) {
    const status = run.status === 'success' ? '✓' : run.status === 'failed' ? '✗' : '○';
    let line = `- ${status} Run ${run.id.slice(0, 8)}`;

    if (run.commitSha) {
      line += ` (${run.commitSha.slice(0, 7)})`;
    }

    line += `: ${run.status}`;

    if (run.errorMessage) {
      line += ` - ${run.errorMessage.slice(0, 100)}${run.errorMessage.length > 100 ? '...' : ''}`;
    }

    lines.push(line);
  }

  return lines.join('\n');
}

/**
 * Generate API integration test requirements for stories with external dependencies
 */
function generateApiIntegrationTestRequirement(
  dependencies: StoryDependency[],
  storyTitle: string
): string {
  const services = dependencies.map(d => d.service).join(', ');
  const envVars = dependencies.map(d => d.envVarName);

  const testExamples = dependencies.slice(0, 2).map(dep => {
    return `
  describe('${dep.service} Integration', () => {
    it('should have ${dep.envVarName} configured', () => {
      expect(process.env.${dep.envVarName}).toBeDefined();
      expect(process.env.${dep.envVarName}).not.toBe('');
    });

    it('should connect to ${dep.service} API successfully', async () => {
      // Make a lightweight test call to verify connectivity
      // This should be a simple health check or test endpoint
      const response = await fetch('YOUR_API_TEST_ENDPOINT');
      expect(response.ok).toBe(true);
    });
  });`;
  }).join('\n');

  return `## REQUIRED: API Integration Tests

This story "${storyTitle}" integrates with external services: ${services}

You MUST create integration tests that verify:
1. API credentials are configured (environment variables exist and are non-empty)
2. API is reachable (make a lightweight test call with timeout)
3. Response format is valid (basic validation of response structure)

Required environment variables to test:
${envVars.map(v => `- ${v}`).join('\n')}

Example test patterns (create similar tests in your test files):
\`\`\`typescript${testExamples}
\`\`\`

**CRITICAL:** DO NOT mark this story as complete without these integration tests.
If tests fail due to missing credentials, ensure the API keys are configured in project secrets.`;
}

/**
 * Generate the main prompt template
 * Based on the PROMPT_build.md template from Otto open-source
 */
function generatePromptTemplate(params: {
  project: Project;
  prdContent: PrdContent | null;
  story: StoryBlock;
  qualityGates: string[];
  recentProgress: string;
  context: PromptContext;
  orgContext?: string | undefined;
  pmFeedback?: string[] | undefined;
  agentRole?: string | undefined;
  skillsBlock?: string | undefined;
}): string {
  const { project, prdContent, story, qualityGates, recentProgress, context, orgContext, pmFeedback, agentRole, skillsBlock } = params;

  const repoRoot = context.repoRoot ?? '/workspace';
  const iteration = context.iteration ?? 1;
  const noCommit = context.noCommit ?? false;

  // Build paths based on repo root
  const prdPath = `${repoRoot}/.agents/tasks/prd.json`;
  const agentsPath = `${repoRoot}/AGENTS.md`;
  const progressPath = `${repoRoot}/.otto/progress.md`;
  const runsDir = `${repoRoot}/.otto/runs`;
  const guardrailsPath = `${repoRoot}/.otto/guardrails.md`;
  const errorsLogPath = `${repoRoot}/.otto/errors.log`;
  const activityLogPath = `${repoRoot}/.otto/activity.log`;
  const runLogPath = `${runsDir}/run-${context.runId.slice(0, 8)}-iter-${iteration}.log`;
  const runMetaPath = `${runsDir}/run-${context.runId.slice(0, 8)}-iter-${iteration}.md`;

  const qualityGatesFormatted = formatQualityGates(qualityGates);
  const storyBlock = formatStoryBlock(story, prdContent);

  return `# Build

You are an autonomous coding agent. Your task is to complete the work for exactly one story and record the outcome.

## Paths
- PRD: ${prdPath}
- AGENTS (optional): ${agentsPath}
- Progress Log: ${progressPath} (patterns + recent summaries only)
- Runs Directory: ${runsDir} (detailed per-iteration logs)
- Guardrails: ${guardrailsPath}
- Errors Log: ${errorsLogPath}
- Activity Log: ${activityLogPath}
- No-commit: ${noCommit}
- Repo Root: ${repoRoot}
- Run ID: ${context.runId}
- Iteration: ${iteration}
- Run Log: ${runLogPath}
- Run Summary: ${runMetaPath}

## Global Quality Gates (apply to every story)
${qualityGatesFormatted}

## Selected Story (Do not change scope)
ID: ${story.id}
Title: ${story.title}

Story details:
${storyBlock}

If the story details are empty or missing, STOP and report that the PRD story format could not be parsed.

## Rules (Non-Negotiable)
- Implement **only** the work required to complete the selected story.
- Complete all tasks associated with this story (and only this story).
- Do NOT ask the user questions.
- Do NOT change unrelated code.
- Do NOT assume something is unimplemented — confirm by reading code.
- Implement completely; no placeholders or stubs.
- If No-commit is true, do NOT commit or push changes.
- Do NOT edit the PRD JSON (status is handled by the loop).
- All changes made during the run must be committed (including updates to progress/logs).
 - Before committing, perform a final **security**, **performance**, and **regression** review of your changes.
${skillsBlock ? `\n${skillsBlock}\n` : ''}
## Your Task (Do this in order)
1. Read ${guardrailsPath} before any code changes.
2. Read ${errorsLogPath} for repeated failures to avoid.
3. Read ${prdPath} for global context (do not edit).
4. Read ${progressPath} for codebase patterns and recent story context.
5. If you need details about a previous story's implementation, check ${runsDir} for the relevant run summary files (e.g., \`run-*-iter-*.md\`).
6. Fully audit and read all necessary files to understand the task end-to-end before implementing. Do not assume missing functionality.
7. Review the available skills listed above. If a skill is relevant to your story, read its SKILL.md for detailed guidance and patterns.
8. If ${agentsPath} exists, follow its build/test instructions.
9. Implement only the tasks that belong to ${story.id}.
10. Run verification commands listed in the story, the global quality gates, and in ${agentsPath} (if required).
11. If the project has a build or dev workflow, run what applies:
    - Build step (e.g., \`npm run build\`) if defined.
    - Dev server (e.g., \`npm run dev\`, \`wrangler dev\`) if it is the normal validation path.
    - Confirm no runtime/build errors in the console.
12. Perform a brief audit before committing:
    - **Security:** check for obvious vulnerabilities or unsafe handling introduced by your changes.
    - **Performance:** check for avoidable regressions (extra queries, heavy loops, unnecessary re-renders).
    - **Regression:** verify existing behavior that could be impacted still works.
13. If No-commit is false, read the commit skill at \`${repoRoot}/.otto/skills/commit/SKILL.md\` (if available), then commit following its conventions.
    - Stage everything: \`git add -A\`
    - Confirm a clean working tree after commit: \`git status --porcelain\` should be empty.
    - After committing, capture the commit hash and subject using:
      \`git show -s --format="%h %s" HEAD\`.
14. Update ${progressPath} - see Progress Entry Format below.

## Progress Entry Format

The progress log has two sections. Only modify the relevant section.

### Section 1: Codebase Patterns (Top of File)
Add reusable patterns discovered during implementation. These persist across all stories.
\`\`\`
## Codebase Patterns
- Pattern: <brief description>
- Pattern: <brief description>
\`\`\`

### Section 2: Recent Story Summaries (Bottom of File)
Add a **brief** summary (3-5 lines max) after completing a story. Keep only essential context.
\`\`\`
### ${story.id}: ${story.title}
- Commit: <hash> <subject>
- Key files: <main files changed>
- Notes: <anything the next iteration needs to know>
\`\`\`

**Important:** Detailed logs (verification output, full file lists, learnings) go in ${runMetaPath}, NOT in progress.md. The progress log should stay under 100 lines total.

## Completion Signal
Only output the completion signal when the **selected story** is fully complete and verified.
When the selected story is complete, output:
<promise>COMPLETE</promise>

Otherwise, end normally without the signal.

## Additional Guardrails
- When authoring documentation, capture the why (tests + implementation intent).
- If you learn how to run/build/test the project, update ${agentsPath} briefly (operational only).
- Keep AGENTS operational only; progress notes belong in ${progressPath}.
- If you hit repeated errors, log them in ${errorsLogPath} and add a Sign to ${guardrailsPath}.

## Recent Progress from Previous Runs
${recentProgress}

## Project Context
- Project: ${project.name}
- Description: ${project.description ?? 'No description'}
- Repository: ${project.githubRepoUrl ?? 'Not connected'}
- Branch: ${project.defaultBranch ?? 'main'}
${agentRole ? `\n## Your Role\n${agentRole}\n` : ''}${orgContext ? `\n## Organization Context\n${orgContext}\n` : ''}${pmFeedback && pmFeedback.length > 0 ? `\n## PM Feedback from Previous Attempt\nAddress the following feedback from the Product Manager's evaluation of your last attempt:\n${pmFeedback.map((f, i) => `${i + 1}. ${f}`).join('\n')}\n` : ''}`;
}

/**
 * Generate a prompt for an agent run
 *
 * @param context - The context for prompt generation including runId, projectId, storyId
 * @returns Generated prompt with metadata
 * @throws StoryValidationError if story data is missing or invalid
 */
export async function generatePrompt(context: PromptContext): Promise<GeneratedPrompt> {
  // Get project
  const project = await getProject(context.projectId);
  if (!project) {
    throw new StoryValidationError('Project not found');
  }

  // Get current PRD
  const prd = await getCurrentPrd(context.projectId);
  let prdContent: PrdContent | null = null;
  let qualityGates: string[] = [];

  if (prd && prd.content) {
    prdContent = prd.content as unknown as PrdContent;
    qualityGates = prdContent.qualityGates ?? [];
  }

  // Get story - if storyId is null, we can't generate a proper prompt
  if (!context.storyId) {
    throw new StoryValidationError('Missing story ID - cannot generate prompt without a story');
  }

  const story = await getStoryByUuid(context.storyId);
  if (!story) {
    throw new StoryValidationError(`Story not found: ${context.storyId}`);
  }

  // Validate story has required data
  if (!story.storyId || !story.title) {
    throw new StoryValidationError('Story is missing required fields (storyId or title)');
  }

  // Get recent runs for progress context
  const recentRuns = await getRecentRuns(context.projectId, 5);
  const recentProgress = formatRecentProgress(recentRuns);

  // Build story block
  const storyBlock: StoryBlock = {
    id: story.storyId,
    title: story.title,
    description: story.description,
    acceptanceCriteria: story.acceptanceCriteria,
    dependsOn: story.dependsOn,
    status: story.status,
  };

  // Get agent assigned to the project for this story type
  let orgContext: string | undefined;
  let agentRole: string | undefined;
  let selectedAgent: Agent | null = null;

  if (context.orgId) {
    try {
      // Try to select an agent from the project's assigned agents
      selectedAgent = await selectAgentForStoryFromProject(context.projectId, {
        title: story.title,
        description: story.description,
      });

      if (selectedAgent) {
        // Get org context relevant to this agent
        const contexts = await getContextForAgent(selectedAgent, context.orgId);
        if (contexts.length > 0) {
          orgContext = contexts
            .map((ctx) => {
              const typeName = ctx.type.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
              return `### ${typeName}: ${ctx.name}\n${ctx.content}`;
            })
            .join('\n\n');
        }

        // Set agent role description
        agentRole = `You are a ${selectedAgent.name} (${selectedAgent.type.replace(/_/g, ' ')}).`;
        if (selectedAgent.capabilities && selectedAgent.capabilities.length > 0) {
          agentRole += ` Your expertise includes: ${selectedAgent.capabilities.join(', ')}.`;
        }
        if (selectedAgent.systemPrompt) {
          agentRole += `\n\n${selectedAgent.systemPrompt}`;
        }
      }
    } catch (error) {
      // Continue without org context if fetching fails
      console.warn('Failed to fetch org context:', error);
    }
  }

  // Get PM feedback from previous evaluation if this is a re-run
  let pmFeedback: string[] | undefined;
  if (context.storyId) {
    try {
      pmFeedback = await getLatestRecommendations(context.storyId);
    } catch (error) {
      // Continue without PM feedback if fetching fails
      console.warn('Failed to fetch PM feedback:', error);
    }
  }

  // Load skills for this run based on agent type and project
  let skillsBlock: string | undefined;
  try {
    const skillDefs = await getSkillsForRun({
      agentType: selectedAgent?.type ?? null,
      projectId: context.projectId,
    });
    if (skillDefs.length > 0) {
      skillsBlock = formatSkillsForPrompt(skillDefs, context.repoRoot ?? '/workspace/repo');
    }
  } catch (error) {
    console.warn('Failed to load skills for run:', error);
  }

  // Check for external API dependencies and add integration test requirements
  const storyDeps = scanStoryForDependencies(story);
  if (storyDeps.length > 0) {
    const apiIntegrationGate = generateApiIntegrationTestRequirement(storyDeps, story.title);
    qualityGates.push(apiIntegrationGate);
  }

  // Generate the prompt
  const prompt = generatePromptTemplate({
    project,
    prdContent,
    story: storyBlock,
    qualityGates,
    recentProgress,
    context,
    orgContext,
    pmFeedback,
    agentRole,
    skillsBlock,
  });

  // Build metadata
  const metadata = {
    runId: context.runId,
    storyId: story.storyId,
    storyTitle: story.title,
    projectName: project.name,
    qualityGates: qualityGates.length > 0 ? qualityGates : [
      'npm run test',
      'npm run lint',
      'npm run typecheck',
      'npm run build',
    ],
    generatedAt: new Date().toISOString(),
  };

  return {
    prompt,
    metadata,
  };
}

/**
 * Store generated prompt in run metadata
 *
 * @param runId - Run ID
 * @param generatedPrompt - The generated prompt with metadata
 */
export async function storePromptInRunMetadata(
  runId: string,
  generatedPrompt: GeneratedPrompt
): Promise<void> {
  const db = getDb();

  // Get current run to preserve existing metadata
  const run = await db
    .select()
    .from(runs)
    .where(eq(runs.id, runId))
    .limit(1);

  if (!run[0]) {
    throw new Error(`Run not found: ${runId}`);
  }

  const currentMetadata = (run[0].metadata as Record<string, unknown>) ?? {};

  // Update run metadata with prompt information
  await db
    .update(runs)
    .set({
      metadata: {
        ...currentMetadata,
        prompt: {
          content: generatedPrompt.prompt,
          metadata: generatedPrompt.metadata,
        },
      },
    })
    .where(eq(runs.id, runId));
}
