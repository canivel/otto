/**
 * GitHub App integration service
 * Handles GitHub App authentication and repository access
 */

import { Octokit } from '@octokit/rest';
import { createAppAuth } from '@octokit/auth-app';
import { eq } from 'drizzle-orm';
import fs from 'fs';
import path from 'path';
import { getDb } from '../db/index.js';
import {
  githubInstallations,
  type GitHubInstallation,
  type NewGitHubInstallation,
} from '../db/schema/index.js';

/**
 * GitHub App configuration from environment variables
 */
export interface GitHubAppConfig {
  appId: string;
  privateKey: string;
  clientId: string;
  clientSecret: string;
}

/**
 * Load the GitHub private key from various sources
 * Supports: file path, base64 encoded, or inline with escaped newlines
 * @returns Private key string or null if not configured
 */
function loadPrivateKey(): string | null {
  // Option 1: File path (recommended for local development)
  const keyPath = process.env['GITHUB_PRIVATE_KEY_PATH'];
  if (keyPath) {
    const resolvedPath = path.isAbsolute(keyPath) ? keyPath : path.resolve(process.cwd(), keyPath);
    if (fs.existsSync(resolvedPath)) {
      return fs.readFileSync(resolvedPath, 'utf8');
    }
  }

  // Option 2: Base64 encoded (for production/containers)
  const base64Key = process.env['GITHUB_PRIVATE_KEY_BASE64'];
  if (base64Key) {
    return Buffer.from(base64Key, 'base64').toString('utf8');
  }

  // Option 3: Inline with escaped newlines (legacy)
  const inlineKey = process.env['GITHUB_PRIVATE_KEY'];
  if (inlineKey) {
    return inlineKey.replace(/\\n/g, '\n');
  }

  return null;
}

/**
 * Get GitHub App configuration from environment variables
 * @returns GitHub App config or null if not configured
 */
export function getGitHubAppConfig(): GitHubAppConfig | null {
  const appId = process.env['GITHUB_APP_ID'];
  const privateKey = loadPrivateKey();
  const clientId = process.env['GITHUB_CLIENT_ID'];
  const clientSecret = process.env['GITHUB_CLIENT_SECRET'];

  if (!appId || !privateKey || !clientId || !clientSecret) {
    return null;
  }

  return {
    appId,
    privateKey,
    clientId,
    clientSecret,
  };
}

/**
 * Create an Octokit instance authenticated as the GitHub App
 * @returns Authenticated Octokit instance
 * @throws Error if GitHub App is not configured
 */
export function createAppOctokit(): Octokit {
  const config = getGitHubAppConfig();
  if (!config) {
    throw new Error('GitHub App is not configured. Please set GITHUB_APP_ID, GITHUB_PRIVATE_KEY, GITHUB_CLIENT_ID, and GITHUB_CLIENT_SECRET.');
  }

  return new Octokit({
    authStrategy: createAppAuth,
    auth: {
      appId: config.appId,
      privateKey: config.privateKey,
      clientId: config.clientId,
      clientSecret: config.clientSecret,
    },
  });
}

/**
 * Get an installation access token for a specific installation
 * @param installationId - GitHub App installation ID
 * @returns Installation access token
 */
export async function getInstallationToken(installationId: number): Promise<string> {
  const config = getGitHubAppConfig();
  if (!config) {
    throw new Error('GitHub App is not configured');
  }

  const auth = createAppAuth({
    appId: config.appId,
    privateKey: config.privateKey,
    clientId: config.clientId,
    clientSecret: config.clientSecret,
  });

  const installationAuth = await auth({
    type: 'installation',
    installationId,
  });

  return installationAuth.token;
}

/**
 * Create an Octokit instance authenticated as an installation
 * @param installationId - GitHub App installation ID
 * @returns Authenticated Octokit instance for the installation
 */
export async function createInstallationOctokit(installationId: number): Promise<Octokit> {
  const token = await getInstallationToken(installationId);
  return new Octokit({ auth: token });
}

/**
 * Repository information returned by the GitHub API
 */
export interface GitHubRepo {
  id: number;
  name: string;
  fullName: string;
  private: boolean;
  description: string | null;
  htmlUrl: string;
  cloneUrl: string;
  defaultBranch: string;
  owner: {
    login: string;
    avatarUrl: string;
  };
}

/**
 * List repositories accessible to an installation
 * @param installationId - GitHub App installation ID
 * @returns List of accessible repositories
 */
export async function listInstallationRepos(installationId: number): Promise<GitHubRepo[]> {
  const octokit = await createInstallationOctokit(installationId);

  const repos: GitHubRepo[] = [];
  let page = 1;
  const perPage = 100;

  // Paginate through all repositories
  let hasMore = true;
  while (hasMore) {
    const response = await octokit.apps.listReposAccessibleToInstallation({
      per_page: perPage,
      page,
    });

    for (const repo of response.data.repositories) {
      repos.push({
        id: repo.id,
        name: repo.name,
        fullName: repo.full_name,
        private: repo.private,
        description: repo.description,
        htmlUrl: repo.html_url,
        cloneUrl: repo.clone_url,
        defaultBranch: repo.default_branch,
        owner: {
          login: repo.owner.login,
          avatarUrl: repo.owner.avatar_url,
        },
      });
    }

    // Check if there are more pages
    if (response.data.repositories.length < perPage) {
      hasMore = false;
    } else {
      page++;
    }
  }

  return repos;
}

/**
 * Get the GitHub App installation URL
 * @returns URL to install the GitHub App
 */
export function getInstallUrl(): string {
  const config = getGitHubAppConfig();
  if (!config) {
    throw new Error('GitHub App is not configured');
  }

  // GitHub App installation URL format
  // Users can install from: https://github.com/apps/<app-name>/installations/new
  // Or we can use the app ID with: https://github.com/settings/installations
  // For direct installation: https://github.com/apps/<app-slug>
  // The safest approach is to use the GitHub Apps settings page
  return `https://github.com/apps`;
}

/**
 * Store a GitHub installation in the database
 * @param orgId - Organization ID in our system
 * @param installationData - Installation data from GitHub
 * @returns Created installation record
 */
export async function storeInstallation(
  orgId: string,
  installationData: {
    installationId: number;
    accountLogin: string;
    accountType: string;
    permissions?: Record<string, string>;
  }
): Promise<GitHubInstallation> {
  const db = getDb();

  const newInstallation: NewGitHubInstallation = {
    orgId,
    installationId: installationData.installationId,
    accountLogin: installationData.accountLogin,
    accountType: installationData.accountType,
    permissions: installationData.permissions,
  };

  const result = await db
    .insert(githubInstallations)
    .values(newInstallation)
    .onConflictDoUpdate({
      target: githubInstallations.installationId,
      set: {
        accountLogin: newInstallation.accountLogin,
        accountType: newInstallation.accountType,
        permissions: newInstallation.permissions,
      },
    })
    .returning();

  const installation = result[0];
  if (!installation) {
    throw new Error('Failed to store installation');
  }

  return installation;
}

/**
 * Get a GitHub installation by ID
 * @param installationId - GitHub installation ID
 * @returns Installation record or null
 */
export async function getInstallationById(installationId: number): Promise<GitHubInstallation | null> {
  const db = getDb();

  const result = await db
    .select()
    .from(githubInstallations)
    .where(eq(githubInstallations.installationId, installationId))
    .limit(1);

  return result[0] ?? null;
}

/**
 * Get a GitHub installation for an organization
 * @param orgId - Organization ID in our system
 * @returns Installation record or null
 */
export async function getInstallationByOrgId(orgId: string): Promise<GitHubInstallation | null> {
  const db = getDb();

  const result = await db
    .select()
    .from(githubInstallations)
    .where(eq(githubInstallations.orgId, orgId))
    .limit(1);

  return result[0] ?? null;
}

/**
 * Delete a GitHub installation
 * @param installationId - GitHub installation ID
 * @returns true if deleted, false if not found
 */
export async function deleteInstallation(installationId: number): Promise<boolean> {
  const db = getDb();

  const result = await db
    .delete(githubInstallations)
    .where(eq(githubInstallations.installationId, installationId))
    .returning();

  return result.length > 0;
}

/**
 * Verify that an organization has access to a specific installation
 * @param orgId - Organization ID
 * @param installationId - GitHub installation ID
 * @returns true if the org has access
 */
export async function verifyOrgInstallationAccess(
  orgId: string,
  installationId: number
): Promise<boolean> {
  const installation = await getInstallationById(installationId);
  return installation !== null && installation.orgId === orgId;
}
