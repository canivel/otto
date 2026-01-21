/**
 * Git Clone Service
 * Handles cloning GitHub repositories using installation tokens
 */

import { simpleGit, SimpleGit, SimpleGitOptions } from 'simple-git';
import { tmpdir } from 'os';
import { join } from 'path';
import { randomUUID } from 'crypto';
import { rm, access, mkdir } from 'fs/promises';
import { getInstallationToken } from './githubService.js';

/**
 * Map of clone IDs to their file paths for cleanup tracking
 */
const clonePaths: Map<string, string> = new Map();

/**
 * Options for cloning a repository
 */
export interface CloneOptions {
  /** GitHub App installation ID for authentication */
  installationId: number;
  /** Repository URL (HTTPS format) */
  repoUrl: string;
  /** Branch to clone (optional, uses default branch if not specified) */
  branch?: string;
}

/**
 * Result of a successful clone operation
 */
export interface CloneResult {
  /** Unique ID for this clone (used for cleanup) */
  cloneId: string;
  /** Path to the cloned repository */
  path: string;
  /** Branch that was cloned */
  branch: string;
}

/**
 * Error thrown when cloning fails
 */
export class GitCloneError extends Error {
  constructor(
    message: string,
    public readonly repoUrl: string,
    public readonly cause?: Error
  ) {
    super(message);
    this.name = 'GitCloneError';
  }
}

/**
 * Parse a GitHub repository URL into owner and repo
 * Supports both HTTPS and git@ formats
 */
export function parseGitHubUrl(url: string): { owner: string; repo: string } | null {
  // HTTPS format: https://github.com/owner/repo or https://github.com/owner/repo.git
  const httpsMatch = url.match(/https?:\/\/github\.com\/([^/]+)\/([^/.]+)(?:\.git)?/);
  if (httpsMatch) {
    return { owner: httpsMatch[1]!, repo: httpsMatch[2]! };
  }

  // SSH format: git@github.com:owner/repo.git
  const sshMatch = url.match(/git@github\.com:([^/]+)\/([^/.]+)(?:\.git)?/);
  if (sshMatch) {
    return { owner: sshMatch[1]!, repo: sshMatch[2]! };
  }

  return null;
}

/**
 * Create an authenticated clone URL using the installation token
 */
function createAuthenticatedUrl(repoUrl: string, token: string): string {
  const parsed = parseGitHubUrl(repoUrl);
  if (!parsed) {
    throw new GitCloneError(`Invalid GitHub repository URL: ${repoUrl}`, repoUrl);
  }

  // Use the x-access-token format for GitHub App authentication
  return `https://x-access-token:${token}@github.com/${parsed.owner}/${parsed.repo}.git`;
}

/**
 * Clone a GitHub repository to a temporary directory
 *
 * @param options - Clone options including installation ID, repo URL, and optional branch
 * @returns Clone result with the clone ID and path
 * @throws GitCloneError if cloning fails
 *
 * @example
 * const result = await cloneRepo({
 *   installationId: 12345,
 *   repoUrl: 'https://github.com/owner/repo',
 *   branch: 'main'
 * });
 * console.log(result.path); // /tmp/otto-clone-abc123/repo
 */
export async function cloneRepo(options: CloneOptions): Promise<CloneResult> {
  const { installationId, repoUrl, branch } = options;

  // Parse the repo URL to validate it
  const parsed = parseGitHubUrl(repoUrl);
  if (!parsed) {
    throw new GitCloneError(`Invalid GitHub repository URL: ${repoUrl}`, repoUrl);
  }

  // Get installation token for authentication
  let token: string;
  try {
    token = await getInstallationToken(installationId);
  } catch (error) {
    throw new GitCloneError(
      `Failed to get installation token for installation ${installationId}: ${error instanceof Error ? error.message : String(error)}`,
      repoUrl,
      error instanceof Error ? error : undefined
    );
  }

  // Create authenticated URL
  const authUrl = createAuthenticatedUrl(repoUrl, token);

  // Create unique clone directory
  const cloneId = randomUUID();
  const cloneDir = join(tmpdir(), `otto-clone-${cloneId}`);
  const repoPath = join(cloneDir, parsed.repo);

  try {
    // Create the parent directory
    await mkdir(cloneDir, { recursive: true });

    // Configure simple-git
    const gitOptions: Partial<SimpleGitOptions> = {
      baseDir: cloneDir,
      binary: 'git',
      maxConcurrentProcesses: 1,
      trimmed: true,
    };

    const git: SimpleGit = simpleGit(gitOptions);

    // Build clone arguments
    const cloneArgs: string[] = ['--depth', '1']; // Shallow clone for efficiency
    if (branch) {
      cloneArgs.push('--branch', branch);
    }

    // Clone the repository
    await git.clone(authUrl, parsed.repo, cloneArgs);

    // Determine which branch was actually cloned
    const repoGit = simpleGit(repoPath);
    const branchInfo = await repoGit.branchLocal();
    const clonedBranch = branchInfo.current || branch || 'main';

    // Track the clone for cleanup
    clonePaths.set(cloneId, cloneDir);

    return {
      cloneId,
      path: repoPath,
      branch: clonedBranch,
    };
  } catch (error) {
    // Clean up on failure
    try {
      await rm(cloneDir, { recursive: true, force: true });
    } catch {
      // Ignore cleanup errors
    }

    // Check for common error patterns and provide clear messages
    const errorMessage = error instanceof Error ? error.message : String(error);

    if (errorMessage.includes('not found') || errorMessage.includes('Repository not found')) {
      throw new GitCloneError(
        `Repository not found: ${repoUrl}. Please verify the repository exists and the installation has access.`,
        repoUrl,
        error instanceof Error ? error : undefined
      );
    }

    if (errorMessage.includes('Could not find remote branch')) {
      throw new GitCloneError(
        `Branch '${branch}' not found in repository: ${repoUrl}`,
        repoUrl,
        error instanceof Error ? error : undefined
      );
    }

    if (errorMessage.includes('Authentication') || errorMessage.includes('Permission denied')) {
      throw new GitCloneError(
        `Authentication failed for repository: ${repoUrl}. Please verify the installation has access to this repository.`,
        repoUrl,
        error instanceof Error ? error : undefined
      );
    }

    throw new GitCloneError(
      `Failed to clone repository ${repoUrl}: ${errorMessage}`,
      repoUrl,
      error instanceof Error ? error : undefined
    );
  }
}

/**
 * Clean up a cloned repository
 *
 * @param cloneId - The clone ID returned from cloneRepo
 * @returns true if cleanup was successful, false if the clone was not found
 *
 * @example
 * const result = await cloneRepo({ ... });
 * // ... work with the repository ...
 * await cleanupRepo(result.cloneId);
 */
export async function cleanupRepo(cloneId: string): Promise<boolean> {
  const cloneDir = clonePaths.get(cloneId);
  if (!cloneDir) {
    return false;
  }

  try {
    // Check if directory exists before trying to remove
    await access(cloneDir);
    await rm(cloneDir, { recursive: true, force: true });
    clonePaths.delete(cloneId);
    return true;
  } catch (error) {
    // Directory might already be deleted
    clonePaths.delete(cloneId);
    return false;
  }
}

/**
 * Get the path for a tracked clone
 *
 * @param cloneId - The clone ID
 * @returns The clone directory path or null if not found
 */
export function getClonePath(cloneId: string): string | null {
  const cloneDir = clonePaths.get(cloneId);
  return cloneDir ?? null;
}

/**
 * Get all tracked clone IDs
 *
 * @returns Array of all tracked clone IDs
 */
export function getTrackedClones(): string[] {
  return Array.from(clonePaths.keys());
}

/**
 * Clean up all tracked clones
 * Useful for cleanup on shutdown
 *
 * @returns Number of clones cleaned up
 */
export async function cleanupAllRepos(): Promise<number> {
  const cloneIds = Array.from(clonePaths.keys());
  let cleanedCount = 0;

  for (const cloneId of cloneIds) {
    const cleaned = await cleanupRepo(cloneId);
    if (cleaned) {
      cleanedCount++;
    }
  }

  return cleanedCount;
}
