/**
 * Git Commit Service
 * Handles git operations for committing and pushing changes after agent runs
 */

import { simpleGit, SimpleGit, SimpleGitOptions } from 'simple-git';
import { getInstallationToken } from './githubService.js';
import { parseGitHubUrl } from './gitCloneService.js';

/**
 * Result of a successful commit and push operation
 */
export interface CommitResult {
  commitSha: string;
  commitMessage: string;
  filesChanged: number;
}

/**
 * Error thrown when git operations fail
 */
export class GitCommitError extends Error {
  constructor(
    message: string,
    public readonly operation: 'stage' | 'commit' | 'push' | 'rollback',
    public readonly cause?: Error
  ) {
    super(message);
    this.name = 'GitCommitError';
  }
}

/**
 * Options for committing changes
 */
export interface CommitOptions {
  /** Path to the repository */
  repoPath: string;
  /** Story ID for the commit message */
  storyId: string;
  /** Story title for the commit message */
  storyTitle: string;
  /** GitHub App installation ID for authentication */
  installationId: number;
  /** Repository URL for pushing */
  repoUrl: string;
  /** Branch to push to */
  branch: string;
}

/**
 * Create a SimpleGit instance for a repository
 */
function createGitInstance(repoPath: string): SimpleGit {
  const gitOptions: Partial<SimpleGitOptions> = {
    baseDir: repoPath,
    binary: 'git',
    maxConcurrentProcesses: 1,
    trimmed: true,
  };
  return simpleGit(gitOptions);
}

/**
 * Generate a conventional commit message for a story
 */
export function generateCommitMessage(storyId: string, storyTitle: string): string {
  // Use conventional commit format: feat(STORY-ID): title
  // Clean the title to remove any special characters that might cause issues
  const cleanTitle = storyTitle
    .replace(/[\r\n]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  return `feat(${storyId}): ${cleanTitle}

Automated commit by Otto Agent.

Story: ${storyId}
`;
}

/**
 * Check if there are any changes to commit
 *
 * @param repoPath - Path to the repository
 * @returns true if there are changes, false otherwise
 */
export async function hasChangesToCommit(repoPath: string): Promise<boolean> {
  const git = createGitInstance(repoPath);

  // Check for any changes (staged, unstaged, or untracked)
  const status = await git.status();

  return (
    status.modified.length > 0 ||
    status.created.length > 0 ||
    status.deleted.length > 0 ||
    status.renamed.length > 0 ||
    status.not_added.length > 0
  );
}

/**
 * Stage all changes in the repository
 *
 * @param repoPath - Path to the repository
 * @returns Number of files staged
 */
export async function stageAllChanges(repoPath: string): Promise<number> {
  const git = createGitInstance(repoPath);

  try {
    // Stage all changes including new files
    await git.add('-A');

    // Get the status to count staged files
    const status = await git.status();
    const stagedCount =
      status.staged.length +
      status.created.filter((f) => status.staged.includes(f)).length;

    return stagedCount;
  } catch (error) {
    throw new GitCommitError(
      `Failed to stage changes: ${error instanceof Error ? error.message : String(error)}`,
      'stage',
      error instanceof Error ? error : undefined
    );
  }
}

/**
 * Create a commit with the staged changes
 *
 * @param repoPath - Path to the repository
 * @param message - Commit message
 * @returns Commit SHA
 */
export async function createCommit(repoPath: string, message: string): Promise<string> {
  const git = createGitInstance(repoPath);

  try {
    // Configure git user for the commit (use project owner's identity if available)
    await git.addConfig('user.email', process.env['GIT_AUTHOR_EMAIL'] ?? 'agent@ottoagent.dev', false, 'local');
    await git.addConfig('user.name', process.env['GIT_AUTHOR_NAME'] ?? 'Otto Agent', false, 'local');

    // Create the commit
    const result = await git.commit(message);

    // Get the commit SHA
    const commitSha = result.commit || '';

    if (!commitSha) {
      throw new Error('No commit SHA returned - commit may have failed');
    }

    return commitSha;
  } catch (error) {
    throw new GitCommitError(
      `Failed to create commit: ${error instanceof Error ? error.message : String(error)}`,
      'commit',
      error instanceof Error ? error : undefined
    );
  }
}

/**
 * Push changes to the remote repository
 *
 * @param repoPath - Path to the repository
 * @param installationId - GitHub App installation ID
 * @param repoUrl - Repository URL
 * @param branch - Branch to push to
 */
export async function pushChanges(
  repoPath: string,
  installationId: number,
  repoUrl: string,
  branch: string
): Promise<void> {
  const git = createGitInstance(repoPath);

  try {
    // Get installation token for authentication
    const token = await getInstallationToken(installationId);

    // Parse the repo URL to construct authenticated URL
    const parsed = parseGitHubUrl(repoUrl);
    if (!parsed) {
      throw new Error(`Invalid GitHub repository URL: ${repoUrl}`);
    }

    // Create authenticated remote URL
    const authUrl = `https://x-access-token:${token}@github.com/${parsed.owner}/${parsed.repo}.git`;

    // Update the remote URL with authentication
    await git.remote(['set-url', 'origin', authUrl]);

    // Push to the branch
    await git.push('origin', branch);
  } catch (error) {
    throw new GitCommitError(
      `Failed to push changes: ${error instanceof Error ? error.message : String(error)}`,
      'push',
      error instanceof Error ? error : undefined
    );
  }
}

/**
 * Rollback all changes in the repository
 * Discards all uncommitted changes and removes untracked files
 *
 * @param repoPath - Path to the repository
 */
export async function rollbackChanges(repoPath: string): Promise<void> {
  const git = createGitInstance(repoPath);

  try {
    // Discard all unstaged changes
    await git.checkout(['--', '.']);

    // Reset any staged changes
    await git.reset(['HEAD']);

    // Remove untracked files and directories
    await git.clean('fd');
  } catch (error) {
    throw new GitCommitError(
      `Failed to rollback changes: ${error instanceof Error ? error.message : String(error)}`,
      'rollback',
      error instanceof Error ? error : undefined
    );
  }
}

/**
 * Commit and push all changes after a successful agent run
 * This is the main function called by the run worker
 *
 * @param options - Commit options
 * @returns Commit result with SHA and details, or null if no changes
 */
export async function commitAndPushChanges(
  options: CommitOptions
): Promise<CommitResult | null> {
  const { repoPath, storyId, storyTitle, installationId, repoUrl, branch } = options;

  // Check if there are any changes to commit
  const hasChanges = await hasChangesToCommit(repoPath);
  if (!hasChanges) {
    return null;
  }

  // Stage all changes
  const filesChanged = await stageAllChanges(repoPath);

  // Generate commit message
  const commitMessage = generateCommitMessage(storyId, storyTitle);

  // Create commit
  const commitSha = await createCommit(repoPath, commitMessage);

  // Push to remote
  await pushChanges(repoPath, installationId, repoUrl, branch);

  return {
    commitSha,
    commitMessage,
    filesChanged,
  };
}
