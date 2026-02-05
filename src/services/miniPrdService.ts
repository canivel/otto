/**
 * Mini-PRD Generation Service
 * Generates focused PRDs for individual feature requests
 * Works with existing project context to create incremental additions
 */

import { spawn } from 'child_process';
import { eq, desc, and, sql } from 'drizzle-orm';
import { getDb } from '../db/index.js';
import {
  prds,
  stories,
  type PRD,
  type Story,
  type NewStory,
  type FeatureRequest,
} from '../db/schema/index.js';
import logger from '../utils/logger.js';
import { type PrdContent, type PrdStory } from './prdService.js';
import { getOAuthToken } from './claudeAuthService.js';
import { activateProject } from './orchestratorService.js';
import { planSkillsForFeature } from './skillPlannerService.js';

/**
 * Context from existing project for mini-PRD generation
 */
export interface ProjectContext {
  projectId: string;
  projectName: string;
  /** Organization ID for fetching OAuth token */
  orgId?: string;
  existingPrd?: PrdContent | undefined;
  existingStories?: Array<{ id: string; title: string; status: string }>;
  repoUrl?: string | undefined;
  stack?: Record<string, string> | undefined;
}

/**
 * Options for mini-PRD generation
 */
export interface GenerateMiniPrdOptions {
  featureRequest: FeatureRequest;
  projectContext: ProjectContext;
  onLog?: (message: string, type: 'info' | 'progress' | 'error' | 'success') => void;
}

/**
 * Generated mini-PRD content
 */
export interface MiniPrdContent {
  version: number;
  project: string;
  featureTitle: string;
  featureOverview: string;
  scope: {
    included: string[];
    excluded: string[];
  };
  stories: PrdStory[];
  dependencies?: string[]; // IDs of existing stories this feature depends on
}

/**
 * Result of mini-PRD generation
 */
export interface MiniPrdResult {
  prd: PRD;
  stories: Story[];
}

/**
 * Check if Claude CLI is available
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
 * Build the prompt for mini-PRD generation
 */
function buildMiniPrdPrompt(options: GenerateMiniPrdOptions): string {
  const { featureRequest, projectContext } = options;
  const parts: string[] = [];

  parts.push(`Generate a focused Mini-PRD (Product Requirements Document) for a SINGLE FEATURE to be added to an existing project.

IMPORTANT: Return ONLY valid JSON. No markdown, no explanations, no code fences, just the JSON object.

The Mini-PRD should follow this exact structure:
{
  "version": 1,
  "project": "${projectContext.projectName}",
  "featureTitle": "Feature title",
  "featureOverview": "Clear description of what this feature does",
  "scope": {
    "included": ["What IS included in this feature"],
    "excluded": ["What is NOT part of this feature"]
  },
  "stories": [
    {
      "id": "FR-001",
      "title": "Short story title",
      "status": "open",
      "dependsOn": [],
      "description": "Detailed description of what needs to be implemented",
      "acceptanceCriteria": ["AC 1", "AC 2", "AC 3"]
    }
  ],
  "dependencies": ["US-003", "US-005"]
}

Guidelines:
1. Generate 2-8 user stories that break down this SINGLE feature
2. Each story should be completable in 1-4 hours by an AI coding agent
3. Stories should have clear, testable acceptance criteria
4. Story IDs should use format FR-XXX (Feature Request) to distinguish from main PRD stories (US-XXX)
5. Use dependency ordering - foundational stories first
6. The "dependencies" field should list IDs of EXISTING project stories that this feature depends on
7. Be specific and actionable - this is for a focused feature, not a whole project

FEATURE REQUEST DETAILS:
Title: ${featureRequest.title}
Description: ${featureRequest.description || 'No description provided'}
Priority: ${featureRequest.priority}/100
Labels: ${featureRequest.labels?.join(', ') || 'None'}
`);

  // Add existing project context
  if (projectContext.existingPrd) {
    parts.push(`
EXISTING PROJECT CONTEXT:
Project Overview: ${projectContext.existingPrd.overview || 'N/A'}
Technology Stack: ${projectContext.stack ? JSON.stringify(projectContext.stack) : 'N/A'}
`);

    // Add existing stories for dependency reference
    if (projectContext.existingStories && projectContext.existingStories.length > 0) {
      parts.push(`
EXISTING STORIES (for dependency reference):
${projectContext.existingStories.map(s => `- ${s.id}: ${s.title} (${s.status})`).join('\n')}

You can reference these story IDs in the "dependencies" field if the new feature depends on existing functionality.
`);
    }
  }

  if (projectContext.repoUrl) {
    parts.push(`Repository: ${projectContext.repoUrl}`);
  }

  parts.push(`
Based on this feature request and project context, generate a focused Mini-PRD with user stories.
Return ONLY the JSON object, nothing else.`);

  return parts.join('\n');
}

/**
 * Run Claude CLI with a prompt
 */
async function runClaudeCli(
  prompt: string,
  log: (message: string, type: 'info' | 'progress' | 'error' | 'success') => void,
  orgId?: string
): Promise<string> {
  // Fetch OAuth token if orgId is provided
  let oauthToken: string | null = null;
  if (orgId) {
    try {
      oauthToken = await getOAuthToken(orgId);
      if (oauthToken) {
        logger.info('Using stored OAuth token for Claude CLI (miniPrd)');
      }
    } catch (error) {
      logger.warn('Failed to fetch OAuth token for miniPrd, continuing without it', { error });
    }
  }

  return new Promise((resolve, reject) => {
    let stdout = '';
    let stderr = '';

    // Build clean environment - only include necessary vars, NO API keys
    const env: Record<string, string | undefined> = {
      // Only copy safe environment variables
      PATH: process.env.PATH,
      HOME: process.env.HOME,
      USERPROFILE: process.env.USERPROFILE,
      APPDATA: process.env.APPDATA,
      LOCALAPPDATA: process.env.LOCALAPPDATA,
      TEMP: process.env.TEMP,
      TMP: process.env.TMP,
      // Disable colors for cleaner output
      NO_COLOR: '1',
      FORCE_COLOR: '0',
    };

    // Add OAuth token - this is the ONLY authentication method we support
    if (oauthToken) {
      env.CLAUDE_CODE_OAUTH_TOKEN = oauthToken;
    } else {
      throw new Error('OAuth token is required. Please configure OAuth token in Claude Auth settings.');
    }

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
      const chunk = data.toString();
      stderr += chunk;
      if (chunk.trim()) {
        log(chunk.trim(), 'info');
      }
    });

    child.on('error', (error) => {
      reject(new Error(`Claude CLI error: ${error.message}`));
    });

    child.on('close', (code) => {
      if (code !== 0) {
        reject(new Error(`Claude CLI exited with code ${code}: ${stderr}`));
        return;
      }
      resolve(stdout);
    });

    // Timeout after 2 minutes (mini-PRDs are smaller)
    const timeout = setTimeout(() => {
      child.kill('SIGTERM');
      log('Generation timed out after 2 minutes', 'error');
      reject(new Error('Claude CLI timed out'));
    }, 2 * 60 * 1000);

    child.on('close', () => clearTimeout(timeout));
  });
}

/**
 * Parse JSON response from Claude output
 */
function parseJsonResponse(output: string): MiniPrdContent {
  const jsonMatch = output.match(/\{[\s\S]*\}/);
  if (!jsonMatch) {
    throw new Error('No JSON object found in Claude response');
  }

  let miniPrd: MiniPrdContent;
  try {
    miniPrd = JSON.parse(jsonMatch[0]) as MiniPrdContent;
  } catch (parseError) {
    throw new Error('Failed to parse generated Mini-PRD as JSON');
  }

  // Validate required fields
  if (!miniPrd.featureTitle || !miniPrd.stories || !Array.isArray(miniPrd.stories)) {
    throw new Error('Generated Mini-PRD is missing required fields');
  }

  // Ensure all stories have required fields
  miniPrd.stories = miniPrd.stories.map((story, index) => ({
    id: story.id || `FR-${String(index + 1).padStart(3, '0')}`,
    title: story.title || 'Untitled Story',
    status: 'open' as const,
    dependsOn: story.dependsOn || [],
    description: story.description || '',
    acceptanceCriteria: story.acceptanceCriteria || [],
  }));

  return miniPrd;
}

/**
 * Get the next version number for a named PRD within a project.
 * Each named PRD has its own independent version sequence.
 */
async function getNextPrdVersion(projectId: string, prdName: string): Promise<number> {
  const db = getDb();

  const result = await db
    .select({ maxVersion: sql<number>`COALESCE(MAX(${prds.version}), 0)` })
    .from(prds)
    .where(and(eq(prds.projectId, projectId), eq(prds.name, prdName)));

  return (result[0]?.maxVersion ?? 0) + 1;
}

/**
 * Generate a PRD name from a feature request title.
 * Capitalizes each word for display purposes.
 */
function prdNameFromTitle(title: string): string {
  return title
    .trim()
    .split(/\s+/)
    .map(w => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())
    .join(' ');
}

/**
 * Create stories from mini-PRD content
 */
async function createStoriesFromMiniPrd(
  prdId: string,
  featureRequestId: string,
  miniPrdContent: MiniPrdContent,
  priority: number
): Promise<Story[]> {
  const db = getDb();
  const createdStories: Story[] = [];

  for (const storyData of miniPrdContent.stories) {
    const storyValues: NewStory = {
      prdId,
      storyId: storyData.id,
      title: storyData.title,
      description: storyData.description ?? null,
      status: 'open',
      dependsOn: storyData.dependsOn ?? null,
      acceptanceCriteria: storyData.acceptanceCriteria ?? null,
      priority, // Inherit priority from feature request
      featureRequestId,
    };

    const result = await db
      .insert(stories)
      .values(storyValues)
      .onConflictDoUpdate({
        target: [stories.prdId, stories.storyId],
        set: {
          title: sql`excluded.title`,
          description: sql`excluded.description`,
          dependsOn: sql`excluded.depends_on`,
          acceptanceCriteria: sql`excluded.acceptance_criteria`,
        },
      })
      .returning();

    if (result[0]) {
      createdStories.push(result[0]);
    }
  }

  return createdStories;
}

/**
 * Generate a mini-PRD for a feature request
 */
export async function generateMiniPrd(options: GenerateMiniPrdOptions): Promise<MiniPrdResult> {
  const { featureRequest, projectContext } = options;
  const log = options.onLog || (() => {});

  logger.info('Generating Mini-PRD', {
    featureRequestId: featureRequest.id,
    projectId: projectContext.projectId,
  });

  log('Starting Mini-PRD generation...', 'info');

  // Check Claude CLI availability
  const cliAvailable = await isClaudeCliAvailable();
  if (!cliAvailable) {
    log('Claude CLI not available', 'error');
    throw new Error('Claude CLI not available');
  }

  const prompt = buildMiniPrdPrompt(options);

  try {
    log('Generating feature stories with Claude...', 'progress');
    const result = await runClaudeCli(prompt, log, projectContext.orgId);

    log('Parsing generated Mini-PRD...', 'progress');
    const miniPrdContent = parseJsonResponse(result);

    // Create a named PRD from the feature request title (each feature request gets its own PRD)
    const prdName = prdNameFromTitle(featureRequest.title);
    const version = await getNextPrdVersion(projectContext.projectId, prdName);

    // Store the mini-PRD with its own name and version sequence
    const db = getDb();
    const prdResult = await db
      .insert(prds)
      .values({
        projectId: projectContext.projectId,
        name: prdName,
        version,
        content: miniPrdContent as unknown as Record<string, unknown>,
        isMiniPrd: true,
        featureRequestId: featureRequest.id,
      })
      .returning();

    const prd = prdResult[0];
    if (!prd) {
      throw new Error('Failed to create mini-PRD');
    }

    // Create stories
    log('Creating stories from Mini-PRD...', 'progress');
    const createdStories = await createStoriesFromMiniPrd(
      prd.id,
      featureRequest.id,
      miniPrdContent,
      featureRequest.priority
    );

    // Plan skills for the feature request (non-blocking)
    try {
      const description = miniPrdContent.featureOverview || featureRequest.description || '';
      await planSkillsForFeature(
        projectContext.projectId,
        featureRequest.title,
        description,
        projectContext.orgId
      );
      log('Skills planned for feature', 'info');
    } catch (error) {
      logger.warn('Skill planning failed for feature (non-fatal)', {
        featureRequestId: featureRequest.id,
        error: error instanceof Error ? error.message : 'Unknown',
      });
    }

    // Reactivate orchestration so the orchestrator picks up the new stories
    // (it may have been marked 'completed' when previous PRD stories were all done)
    await activateProject(projectContext.projectId);

    logger.info('Mini-PRD generated successfully', {
      featureRequestId: featureRequest.id,
      prdId: prd.id,
      storiesCount: createdStories.length,
    });

    log(`Mini-PRD generated with ${createdStories.length} stories`, 'success');

    return { prd, stories: createdStories };
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    log(`Mini-PRD generation failed: ${message}`, 'error');
    throw error;
  }
}

/**
 * Get existing project context for mini-PRD generation
 */
export async function getProjectContext(projectId: string): Promise<ProjectContext | null> {
  const db = getDb();

  // Get project info
  const { projects } = await import('../db/schema/index.js');
  const projectResult = await db
    .select()
    .from(projects)
    .where(eq(projects.id, projectId))
    .limit(1);

  const project = projectResult[0];
  if (!project) {
    return null;
  }

  // Get current PRD
  const prdResult = await db
    .select()
    .from(prds)
    .where(and(eq(prds.projectId, projectId), eq(prds.isMiniPrd, false)))
    .orderBy(desc(prds.version))
    .limit(1);

  const currentPrd = prdResult[0];

  // Get existing stories
  const existingStories = currentPrd
    ? await db
        .select({
          id: stories.storyId,
          title: stories.title,
          status: stories.status,
        })
        .from(stories)
        .where(eq(stories.prdId, currentPrd.id))
    : [];

  const prdContent = currentPrd?.content as PrdContent | undefined;

  return {
    projectId,
    projectName: project.name,
    orgId: project.orgId,
    existingPrd: prdContent,
    existingStories,
    repoUrl: project.githubRepoUrl ?? undefined,
    stack: prdContent?.stack,
  };
}

/**
 * Validate mini-PRD content
 */
export function validateMiniPrdContent(content: unknown): { valid: boolean; errors: string[] } {
  const errors: string[] = [];

  if (!content || typeof content !== 'object') {
    return { valid: false, errors: ['Mini-PRD content must be an object'] };
  }

  const prd = content as Record<string, unknown>;

  if (typeof prd['featureTitle'] !== 'string' || !prd['featureTitle']) {
    errors.push('featureTitle is required');
  }

  if (!Array.isArray(prd['stories'])) {
    errors.push('stories must be an array');
  } else if (prd['stories'].length === 0) {
    errors.push('stories cannot be empty');
  }

  return {
    valid: errors.length === 0,
    errors,
  };
}
