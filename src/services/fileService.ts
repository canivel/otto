/**
 * File Service
 * Handles fetching file trees and contents from GitHub repositories
 */

import { createInstallationOctokit } from './githubService.js';
import { getProjectByIdInOrg } from './projectService.js';
import { getDb } from '../db/index.js';
import { githubInstallations } from '../db/schema/index.js';
import { eq } from 'drizzle-orm';

/**
 * Get the numeric installation ID from a UUID reference
 * The project stores a UUID that references github_installations.id,
 * but the GitHub API needs the numeric installation_id
 */
async function getNumericInstallationId(installationUuid: string): Promise<number | null> {
  const db = getDb();
  const result = await db
    .select({ installationId: githubInstallations.installationId })
    .from(githubInstallations)
    .where(eq(githubInstallations.id, installationUuid))
    .limit(1);
  return result[0]?.installationId ?? null;
}

/**
 * File node in the file tree
 */
export interface FileNode {
  name: string;
  path: string;
  type: 'file' | 'directory';
  size?: number;
  sha: string;
  children?: FileNode[];
}

/**
 * File content result
 */
export interface FileContent {
  path: string;
  name: string;
  size: number;
  encoding: 'utf-8' | 'base64';
  content: string;
  sha: string;
  isBinary: boolean;
  contentType: string;
  lastModified?: string;
}

/**
 * Binary file extensions that should show download option
 */
const BINARY_EXTENSIONS = new Set([
  // Executables
  '.exe', '.dll', '.so', '.dylib', '.bin', '.class',
  // Archives
  '.zip', '.tar', '.gz', '.rar', '.7z', '.bz2',
  // Media
  '.mp3', '.mp4', '.avi', '.mov', '.wav', '.flac',
  '.pdf', '.doc', '.docx', '.xls', '.xlsx', '.ppt', '.pptx',
  // Fonts
  '.ttf', '.otf', '.woff', '.woff2', '.eot',
  // Database
  '.db', '.sqlite', '.mdb',
  // Other
  '.pyc', '.pyo', '.o', '.obj', '.a', '.lib',
]);

/**
 * Image file extensions that can be previewed
 */
const IMAGE_EXTENSIONS = new Set([
  '.png', '.jpg', '.jpeg', '.gif', '.webp', '.svg', '.ico', '.bmp',
]);

/**
 * Get content type from file extension
 */
function getContentType(filename: string): string {
  const ext = filename.toLowerCase().substring(filename.lastIndexOf('.'));

  // Images
  if (ext === '.png') return 'image/png';
  if (ext === '.jpg' || ext === '.jpeg') return 'image/jpeg';
  if (ext === '.gif') return 'image/gif';
  if (ext === '.webp') return 'image/webp';
  if (ext === '.svg') return 'image/svg+xml';
  if (ext === '.ico') return 'image/x-icon';
  if (ext === '.bmp') return 'image/bmp';

  // Text/Code
  if (ext === '.js' || ext === '.mjs' || ext === '.cjs') return 'text/javascript';
  if (ext === '.ts' || ext === '.tsx' || ext === '.mts' || ext === '.cts') return 'text/typescript';
  if (ext === '.jsx') return 'text/javascript';
  if (ext === '.json') return 'application/json';
  if (ext === '.html' || ext === '.htm') return 'text/html';
  if (ext === '.css') return 'text/css';
  if (ext === '.md') return 'text/markdown';
  if (ext === '.yaml' || ext === '.yml') return 'text/yaml';
  if (ext === '.xml') return 'text/xml';
  if (ext === '.py') return 'text/x-python';
  if (ext === '.rb') return 'text/x-ruby';
  if (ext === '.go') return 'text/x-go';
  if (ext === '.rs') return 'text/x-rust';
  if (ext === '.java') return 'text/x-java';
  if (ext === '.c' || ext === '.h') return 'text/x-c';
  if (ext === '.cpp' || ext === '.hpp' || ext === '.cc') return 'text/x-c++';
  if (ext === '.sh' || ext === '.bash') return 'text/x-shellscript';
  if (ext === '.sql') return 'text/x-sql';
  if (ext === '.txt') return 'text/plain';

  // Documents
  if (ext === '.pdf') return 'application/pdf';
  if (ext === '.doc') return 'application/msword';
  if (ext === '.docx') return 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

  // Default
  return 'application/octet-stream';
}

/**
 * Check if a file is binary based on extension
 */
function isBinaryFile(filename: string): boolean {
  const ext = filename.toLowerCase().substring(filename.lastIndexOf('.'));
  return BINARY_EXTENSIONS.has(ext);
}

/**
 * Check if a file is an image
 */
function isImageFile(filename: string): boolean {
  const ext = filename.toLowerCase().substring(filename.lastIndexOf('.'));
  return IMAGE_EXTENSIONS.has(ext);
}

/**
 * Parse GitHub repo URL to get owner and repo
 */
function parseGitHubUrl(url: string): { owner: string; repo: string } | null {
  // Handle URLs like:
  // https://github.com/owner/repo
  // https://github.com/owner/repo.git
  // git@github.com:owner/repo.git

  const httpsMatch = url.match(/github\.com\/([^/]+)\/([^/.]+)/);
  if (httpsMatch && httpsMatch[1] && httpsMatch[2]) {
    return { owner: httpsMatch[1], repo: httpsMatch[2] };
  }

  const sshMatch = url.match(/git@github\.com:([^/]+)\/([^/.]+)/);
  if (sshMatch && sshMatch[1] && sshMatch[2]) {
    return { owner: sshMatch[1], repo: sshMatch[2] };
  }

  return null;
}

/**
 * Get file tree for a project
 */
export async function getProjectFileTree(
  projectId: string,
  orgId: string,
  path?: string
): Promise<FileNode[]> {
  // Get project to verify access and get GitHub info
  const project = await getProjectByIdInOrg(projectId, orgId);
  if (!project) {
    const error = new Error('Project not found');
    (error as Error & { code?: string }).code = 'NOT_FOUND';
    throw error;
  }

  if (!project.githubRepoUrl || !project.githubInstallationId) {
    const error = new Error('Project is not connected to a GitHub repository');
    (error as Error & { code?: string }).code = 'NO_GITHUB';
    throw error;
  }

  const repoInfo = parseGitHubUrl(project.githubRepoUrl);
  if (!repoInfo) {
    const error = new Error('Invalid GitHub repository URL');
    (error as Error & { code?: string }).code = 'INVALID_URL';
    throw error;
  }

  // Look up the numeric installation ID from the UUID
  const numericInstallationId = await getNumericInstallationId(project.githubInstallationId);
  if (!numericInstallationId) {
    const error = new Error('GitHub installation not found');
    (error as Error & { code?: string }).code = 'NO_GITHUB';
    throw error;
  }

  const octokit = await createInstallationOctokit(numericInstallationId);

  // Get contents at the specified path
  const response = await octokit.repos.getContent({
    owner: repoInfo.owner,
    repo: repoInfo.repo,
    path: path || '',
    ref: project.defaultBranch || 'main',
  });

  // Handle single file response (when path points to a file, not directory)
  if (!Array.isArray(response.data)) {
    // Single file or directory returned directly
    const dataType = response.data.type as string;
    const singleNode: FileNode = {
      name: response.data.name,
      path: response.data.path,
      type: dataType === 'dir' ? 'directory' : 'file',
      sha: response.data.sha,
    };
    if ('size' in response.data && typeof response.data.size === 'number') {
      singleNode.size = response.data.size;
    }
    return [singleNode];
  }

  // Map directory contents to FileNode array
  const nodes: FileNode[] = response.data.map((item) => {
    const node: FileNode = {
      name: item.name,
      path: item.path,
      type: item.type === 'dir' ? 'directory' : 'file',
      sha: item.sha,
    };
    if ('size' in item && typeof item.size === 'number') {
      node.size = item.size;
    }
    return node;
  });

  // Sort: directories first, then files, both alphabetically
  nodes.sort((a, b) => {
    if (a.type !== b.type) {
      return a.type === 'directory' ? -1 : 1;
    }
    return a.name.localeCompare(b.name);
  });

  return nodes;
}

/**
 * Get file content for a specific file in a project
 */
export async function getProjectFileContent(
  projectId: string,
  orgId: string,
  filePath: string
): Promise<FileContent> {
  // Get project to verify access and get GitHub info
  const project = await getProjectByIdInOrg(projectId, orgId);
  if (!project) {
    const error = new Error('Project not found');
    (error as Error & { code?: string }).code = 'NOT_FOUND';
    throw error;
  }

  if (!project.githubRepoUrl || !project.githubInstallationId) {
    const error = new Error('Project is not connected to a GitHub repository');
    (error as Error & { code?: string }).code = 'NO_GITHUB';
    throw error;
  }

  const repoInfo = parseGitHubUrl(project.githubRepoUrl);
  if (!repoInfo) {
    const error = new Error('Invalid GitHub repository URL');
    (error as Error & { code?: string }).code = 'INVALID_URL';
    throw error;
  }

  // Look up the numeric installation ID from the UUID
  const numericInstallationId = await getNumericInstallationId(project.githubInstallationId);
  if (!numericInstallationId) {
    const error = new Error('GitHub installation not found');
    (error as Error & { code?: string }).code = 'NO_GITHUB';
    throw error;
  }

  const octokit = await createInstallationOctokit(numericInstallationId);

  // Get file content
  const response = await octokit.repos.getContent({
    owner: repoInfo.owner,
    repo: repoInfo.repo,
    path: filePath,
    ref: project.defaultBranch || 'main',
  });

  // Verify it's a file, not a directory
  if (Array.isArray(response.data) || response.data.type !== 'file') {
    const error = new Error('Path is a directory, not a file');
    (error as Error & { code?: string }).code = 'IS_DIRECTORY';
    throw error;
  }

  const fileData = response.data;
  const isBinary = isBinaryFile(fileData.name);
  const isImage = isImageFile(fileData.name);
  const contentType = getContentType(fileData.name);

  // For images and binary files, return base64 content
  // For text files, decode to UTF-8
  let content: string;
  let encoding: 'utf-8' | 'base64';

  if (isBinary || isImage) {
    content = fileData.content || '';
    encoding = 'base64';
  } else {
    // Decode base64 content to UTF-8
    try {
      content = Buffer.from(fileData.content || '', 'base64').toString('utf-8');
      encoding = 'utf-8';
    } catch {
      // If decoding fails, treat as binary
      content = fileData.content || '';
      encoding = 'base64';
    }
  }

  return {
    path: fileData.path,
    name: fileData.name,
    size: fileData.size,
    encoding,
    content,
    sha: fileData.sha,
    isBinary: isBinary && !isImage,
    contentType,
  };
}
