/**
 * LLM Service
 * Provides Claude Code CLI integration for AI-powered features
 * Uses the local Claude Code CLI (authenticated via your Claude session)
 * instead of direct API calls
 */

import { spawn } from 'child_process';
import logger from '../utils/logger.js';

/**
 * Check if Claude CLI is available
 */
async function isClaudeCliAvailable(): Promise<boolean> {
  return new Promise((resolve) => {
    const child = spawn('claude', ['--version'], {
      stdio: ['pipe', 'pipe', 'pipe'],
      shell: true,
    });

    child.on('error', () => {
      resolve(false);
    });

    child.on('close', (code) => {
      resolve(code === 0);
    });

    // Timeout after 5 seconds
    setTimeout(() => {
      child.kill();
      resolve(false);
    }, 5000);
  });
}

/**
 * Check if LLM service is configured (Claude CLI is available)
 */
export async function isLlmConfigured(): Promise<boolean> {
  return isClaudeCliAvailable();
}

/**
 * Check if LLM service is configured (sync version for quick checks)
 * Returns true if we should attempt to use Claude CLI
 * The actual availability is checked when we try to generate
 */
export function isLlmConfiguredSync(): boolean {
  // In development, we assume Claude CLI might be available
  // The actual check happens during generation
  return true;
}

export interface GeneratePrdOptions {
  /** Project name */
  projectName: string;
  /** Project ID (for logging) */
  projectId?: string;
  /** GitHub repository URL */
  repoUrl?: string;
  /** Repository description from GitHub */
  repoDescription?: string;
  /** Main programming language */
  language?: string;
  /** Technology stack hints */
  stack?: string[];
  /** User-provided description or goals */
  userDescription?: string;
  /** Callback for logging progress */
  onLog?: (message: string, type: 'info' | 'progress' | 'error' | 'success') => void;
}

export interface GeneratedPrd {
  version: number;
  project: string;
  overview: string;
  goals: string[];
  nonGoals: string[];
  successMetrics: string[];
  openQuestions: string[];
  stack: Record<string, string>;
  routes?: Array<{ path: string; name: string; purpose?: string }>;
  uiNotes?: string[];
  dataModel?: Array<{ entity: string; fields: string[] }>;
  rules: string[];
  qualityGates: string[];
  stories: Array<{
    id: string;
    title: string;
    status: 'open';
    dependsOn: string[];
    description: string;
    acceptanceCriteria: string[];
  }>;
}

/**
 * Build the prompt for PRD generation
 */
function buildPrdPrompt(options: GeneratePrdOptions): string {
  const parts: string[] = [];

  parts.push(`Generate a comprehensive Product Requirements Document (PRD) for the following project.

IMPORTANT: Return ONLY valid JSON. No markdown, no explanations, no code fences, just the JSON object.

The PRD should follow this exact structure:
{
  "version": 1,
  "project": "Project Name",
  "overview": "A clear description of what the project does",
  "goals": ["Goal 1", "Goal 2"],
  "nonGoals": ["What this project will NOT do"],
  "successMetrics": ["How to measure success"],
  "openQuestions": ["Questions that need answers"],
  "stack": { "frontend": "React", "backend": "Node.js" },
  "routes": [{ "path": "/api/users", "name": "Users API", "purpose": "Manage users" }],
  "uiNotes": ["UI/UX considerations"],
  "dataModel": [{ "entity": "User", "fields": ["id", "email", "name"] }],
  "rules": ["Business rules and constraints"],
  "qualityGates": ["npm run typecheck", "npm run build", "npm run test"],
  "stories": [
    {
      "id": "US-001",
      "title": "Short story title",
      "status": "open",
      "dependsOn": [],
      "description": "Detailed description of what needs to be implemented",
      "acceptanceCriteria": ["AC 1", "AC 2", "AC 3"]
    }
  ]
}

Guidelines:
1. Generate 5-15 user stories that break down the work into small, implementable chunks
2. Each story should be completable in 1-4 hours by an AI coding agent
3. Stories should have clear, testable acceptance criteria
4. Use dependency ordering - foundational stories first (US-001, US-002), dependent stories reference them
5. Include setup stories (project setup, CI/CD, testing) early in the sequence
6. qualityGates should include commands that verify the code works
7. Be specific and actionable - avoid vague requirements

PROJECT DETAILS:
`);

  parts.push(`Project Name: ${options.projectName}`);

  if (options.repoUrl) {
    parts.push(`GitHub Repository: ${options.repoUrl}`);
  }

  if (options.repoDescription) {
    parts.push(`Repository Description: ${options.repoDescription}`);
  }

  if (options.language) {
    parts.push(`Primary Language: ${options.language}`);
  }

  if (options.stack && options.stack.length > 0) {
    parts.push(`Technology Stack: ${options.stack.join(', ')}`);
  }

  if (options.userDescription) {
    parts.push(`\nAdditional Context from User:\n${options.userDescription}`);
  }

  parts.push(`\nBased on this information, generate a comprehensive PRD with user stories. Return ONLY the JSON object, nothing else.`);

  return parts.join('\n');
}

/**
 * Generate a PRD using Claude Code CLI
 */
export async function generatePrd(options: GeneratePrdOptions): Promise<GeneratedPrd> {
  const log = options.onLog || (() => {});

  logger.info('Generating PRD with Claude CLI', { projectName: options.projectName });
  log('Starting PRD generation...', 'info');

  // Check if Claude CLI is available
  log('Checking Claude CLI availability...', 'progress');
  const cliAvailable = await isClaudeCliAvailable();
  if (!cliAvailable) {
    log('Claude CLI not available', 'error');
    throw new Error('Claude CLI not available. Please install @anthropic-ai/claude-code and authenticate.');
  }
  log('Claude CLI connected', 'success');

  const prompt = buildPrdPrompt(options);

  try {
    // Run Claude CLI with the prompt
    log('Sending request to Claude...', 'progress');
    const result = await runClaudeCli(prompt, log);

    // Parse the JSON response
    log('Parsing generated PRD...', 'progress');
    const prd = parseJsonResponse(result, options.projectName);

    logger.info('PRD generated successfully', {
      projectName: options.projectName,
      storiesCount: prd.stories.length,
    });

    log(`PRD generated with ${prd.stories.length} user stories`, 'success');

    return prd;
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    log(`Generation failed: ${message}`, 'error');
    throw error;
  }
}

/**
 * Run Claude CLI with a prompt (passed via stdin)
 */
async function runClaudeCli(
  prompt: string,
  log: (message: string, type: 'info' | 'progress' | 'error' | 'success') => void
): Promise<string> {
  return new Promise((resolve, reject) => {
    let stdout = '';
    let stderr = '';
    let outputStarted = false;

    // Use claude --print with prompt piped via stdin for large prompts
    const child = spawn('claude', ['--print'], {
      stdio: ['pipe', 'pipe', 'pipe'],
      shell: true,
      env: {
        ...process.env,
        // Disable colors for cleaner output
        NO_COLOR: '1',
        FORCE_COLOR: '0',
      },
    });

    // Write prompt to stdin and close it
    if (child.stdin) {
      child.stdin.write(prompt);
      child.stdin.end();
    }

    child.stdout?.on('data', (data: Buffer) => {
      const chunk = data.toString();
      stdout += chunk;

      // Log progress as we receive output
      if (!outputStarted) {
        outputStarted = true;
        log('Claude is generating PRD...', 'progress');
      }

      // Try to detect what Claude is working on based on output
      if (chunk.includes('"overview"')) {
        log('Generating project overview...', 'progress');
      } else if (chunk.includes('"goals"')) {
        log('Defining project goals...', 'progress');
      } else if (chunk.includes('"stack"')) {
        log('Recommending technology stack...', 'progress');
      } else if (chunk.includes('"stories"')) {
        log('Creating user stories...', 'progress');
      } else if (chunk.includes('"acceptanceCriteria"')) {
        log('Adding acceptance criteria...', 'progress');
      }
    });

    child.stderr?.on('data', (data: Buffer) => {
      const chunk = data.toString();
      stderr += chunk;
      // Log stderr as info (Claude CLI may output status to stderr)
      if (chunk.trim()) {
        log(chunk.trim(), 'info');
      }
    });

    child.on('error', (error) => {
      logger.error('Claude CLI process error', { error: error.message });
      reject(new Error(`Claude CLI error: ${error.message}`));
    });

    child.on('close', (code) => {
      if (code !== 0) {
        logger.error('Claude CLI failed', { code, stderr });
        reject(new Error(`Claude CLI exited with code ${code}: ${stderr}`));
        return;
      }

      resolve(stdout);
    });

    // Timeout after 3 minutes
    const timeout = setTimeout(() => {
      child.kill('SIGTERM');
      log('Generation timed out after 3 minutes', 'error');
      reject(new Error('Claude CLI timed out after 3 minutes'));
    }, 3 * 60 * 1000);

    child.on('close', () => {
      clearTimeout(timeout);
    });
  });
}

/**
 * Parse JSON response from Claude CLI output
 */
function parseJsonResponse(output: string, _projectName: string): GeneratedPrd {
  // Try to extract JSON from the response
  // Claude might include some text before/after the JSON
  const jsonMatch = output.match(/\{[\s\S]*\}/);
  if (!jsonMatch) {
    logger.error('No JSON found in Claude response', { output: output.substring(0, 500) });
    throw new Error('No JSON object found in Claude response');
  }

  let prd: GeneratedPrd;
  try {
    prd = JSON.parse(jsonMatch[0]) as GeneratedPrd;
  } catch (parseError) {
    logger.error('Failed to parse PRD JSON', {
      error: parseError instanceof Error ? parseError.message : 'Unknown error',
      response: jsonMatch[0].substring(0, 500),
    });
    throw new Error('Failed to parse generated PRD as JSON');
  }

  // Validate required fields
  if (!prd.project || !prd.stories || !Array.isArray(prd.stories)) {
    throw new Error('Generated PRD is missing required fields');
  }

  // Ensure version is set
  prd.version = 1;

  // Ensure all stories have required fields
  prd.stories = prd.stories.map((story, index) => ({
    id: story.id || `US-${String(index + 1).padStart(3, '0')}`,
    title: story.title || 'Untitled Story',
    status: 'open' as const,
    dependsOn: story.dependsOn || [],
    description: story.description || '',
    acceptanceCriteria: story.acceptanceCriteria || [],
  }));

  return prd;
}

/**
 * Generate stories from an existing PRD overview
 */
export async function generateStoriesFromPrd(
  prdOverview: string,
  existingStories: string[] = []
): Promise<GeneratedPrd['stories']> {
  const cliAvailable = await isClaudeCliAvailable();
  if (!cliAvailable) {
    throw new Error('Claude CLI not available');
  }

  const prompt = `Generate user stories based on the provided PRD overview.

Each story should:
1. Have a unique ID (US-XXX format)
2. Be implementable in 1-4 hours by an AI coding agent
3. Have clear, testable acceptance criteria
4. Reference dependencies on other stories where needed

Return a JSON array of stories (ONLY the JSON array, nothing else):
[
  {
    "id": "US-001",
    "title": "Short title",
    "status": "open",
    "dependsOn": [],
    "description": "What needs to be done",
    "acceptanceCriteria": ["AC 1", "AC 2"]
  }
]

PRD Overview:
${prdOverview}

${existingStories.length > 0 ? `Existing stories to avoid duplicating: ${existingStories.join(', ')}\n\n` : ''}Generate 5-10 new user stories.`;

  // Use a no-op logger for stories generation
  const result = await runClaudeCli(prompt, () => {});

  // Parse JSON array
  const jsonMatch = result.match(/\[[\s\S]*\]/);
  if (!jsonMatch) {
    throw new Error('No JSON array found in response');
  }

  return JSON.parse(jsonMatch[0]) as GeneratedPrd['stories'];
}
