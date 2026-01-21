/**
 * Tests for Git Clone Service
 */

/* eslint-disable @typescript-eslint/no-explicit-any */
/* eslint-disable @typescript-eslint/no-unsafe-argument */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  parseGitHubUrl,
  cloneRepo,
  cleanupRepo,
  getClonePath,
  getTrackedClones,
  cleanupAllRepos,
  GitCloneError,
} from './gitCloneService.js';

// Mock the githubService module
vi.mock('./githubService.js', () => ({
  getInstallationToken: vi.fn(),
}));

// Mock simple-git
vi.mock('simple-git', () => ({
  simpleGit: vi.fn(),
}));

// Mock fs/promises
vi.mock('fs/promises', () => ({
  rm: vi.fn(),
  access: vi.fn(),
  mkdir: vi.fn(),
}));

import { getInstallationToken } from './githubService.js';
import { simpleGit } from 'simple-git';
import { rm, access, mkdir } from 'fs/promises';

describe('gitCloneService', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(async () => {
    // Clean up any tracked clones
    await cleanupAllRepos();
  });

  describe('parseGitHubUrl', () => {
    it('should parse HTTPS URL without .git suffix', () => {
      const result = parseGitHubUrl('https://github.com/owner/repo');
      expect(result).toEqual({ owner: 'owner', repo: 'repo' });
    });

    it('should parse HTTPS URL with .git suffix', () => {
      const result = parseGitHubUrl('https://github.com/owner/repo.git');
      expect(result).toEqual({ owner: 'owner', repo: 'repo' });
    });

    it('should parse SSH URL', () => {
      const result = parseGitHubUrl('git@github.com:owner/repo.git');
      expect(result).toEqual({ owner: 'owner', repo: 'repo' });
    });

    it('should parse SSH URL without .git suffix', () => {
      const result = parseGitHubUrl('git@github.com:owner/repo');
      expect(result).toEqual({ owner: 'owner', repo: 'repo' });
    });

    it('should handle repo names with hyphens', () => {
      const result = parseGitHubUrl('https://github.com/my-org/my-repo');
      expect(result).toEqual({ owner: 'my-org', repo: 'my-repo' });
    });

    it('should return null for invalid URLs', () => {
      expect(parseGitHubUrl('not-a-url')).toBeNull();
      expect(parseGitHubUrl('https://gitlab.com/owner/repo')).toBeNull();
      expect(parseGitHubUrl('')).toBeNull();
    });
  });

  describe('cloneRepo', () => {
    it('should throw GitCloneError for invalid repo URL', async () => {
      await expect(
        cloneRepo({
          installationId: 12345,
          repoUrl: 'invalid-url',
        })
      ).rejects.toThrow(GitCloneError);

      await expect(
        cloneRepo({
          installationId: 12345,
          repoUrl: 'invalid-url',
        })
      ).rejects.toThrow('Invalid GitHub repository URL');
    });

    it('should throw GitCloneError when token retrieval fails', async () => {
      vi.mocked(getInstallationToken).mockRejectedValue(new Error('Token error'));

      await expect(
        cloneRepo({
          installationId: 12345,
          repoUrl: 'https://github.com/owner/repo',
        })
      ).rejects.toThrow(GitCloneError);

      await expect(
        cloneRepo({
          installationId: 12345,
          repoUrl: 'https://github.com/owner/repo',
        })
      ).rejects.toThrow('Failed to get installation token');
    });

    it('should clone repository successfully', async () => {
      vi.mocked(getInstallationToken).mockResolvedValue('test-token');
      vi.mocked(mkdir).mockResolvedValue(undefined);
      vi.mocked(rm).mockResolvedValue(undefined);

      const mockGit = {
        clone: vi.fn().mockResolvedValue(undefined),
      };

      const mockRepoGit = {
        branchLocal: vi.fn().mockResolvedValue({ current: 'main' }),
      };

      vi.mocked(simpleGit)
        .mockReturnValueOnce(mockGit as any)
        .mockReturnValueOnce(mockRepoGit as any);

      const result = await cloneRepo({
        installationId: 12345,
        repoUrl: 'https://github.com/owner/repo',
      });

      expect(result).toHaveProperty('cloneId');
      expect(result).toHaveProperty('path');
      expect(result).toHaveProperty('branch', 'main');
      expect(result.path).toContain('repo');
      expect(getInstallationToken).toHaveBeenCalledWith(12345);
      expect(mockGit.clone).toHaveBeenCalled();
    });

    it('should clone specific branch when specified', async () => {
      vi.mocked(getInstallationToken).mockResolvedValue('test-token');
      vi.mocked(mkdir).mockResolvedValue(undefined);
      vi.mocked(rm).mockResolvedValue(undefined);

      const mockGit = {
        clone: vi.fn().mockResolvedValue(undefined),
      };

      const mockRepoGit = {
        branchLocal: vi.fn().mockResolvedValue({ current: 'develop' }),
      };

      vi.mocked(simpleGit)
        .mockReturnValueOnce(mockGit as any)
        .mockReturnValueOnce(mockRepoGit as any);

      const result = await cloneRepo({
        installationId: 12345,
        repoUrl: 'https://github.com/owner/repo',
        branch: 'develop',
      });

      expect(result.branch).toBe('develop');
      expect(mockGit.clone).toHaveBeenCalledWith(
        expect.any(String),
        'repo',
        ['--depth', '1', '--branch', 'develop']
      );
    });

    it('should throw GitCloneError with clear message for non-existent repo', async () => {
      vi.mocked(getInstallationToken).mockResolvedValue('test-token');
      vi.mocked(mkdir).mockResolvedValue(undefined);
      vi.mocked(rm).mockResolvedValue(undefined);

      const mockGit = {
        clone: vi.fn().mockRejectedValue(new Error('Repository not found')),
      };

      vi.mocked(simpleGit).mockReturnValue(mockGit as any);

      await expect(
        cloneRepo({
          installationId: 12345,
          repoUrl: 'https://github.com/owner/nonexistent',
        })
      ).rejects.toThrow('Repository not found');

      await expect(
        cloneRepo({
          installationId: 12345,
          repoUrl: 'https://github.com/owner/nonexistent',
        })
      ).rejects.toThrow('Please verify the repository exists');
    });

    it('should throw GitCloneError for non-existent branch', async () => {
      vi.mocked(getInstallationToken).mockResolvedValue('test-token');
      vi.mocked(mkdir).mockResolvedValue(undefined);
      vi.mocked(rm).mockResolvedValue(undefined);

      const mockGit = {
        clone: vi.fn().mockRejectedValue(new Error('Could not find remote branch')),
      };

      vi.mocked(simpleGit).mockReturnValue(mockGit as any);

      await expect(
        cloneRepo({
          installationId: 12345,
          repoUrl: 'https://github.com/owner/repo',
          branch: 'nonexistent-branch',
        })
      ).rejects.toThrow("Branch 'nonexistent-branch' not found");
    });

    it('should clean up on clone failure', async () => {
      vi.mocked(getInstallationToken).mockResolvedValue('test-token');
      vi.mocked(mkdir).mockResolvedValue(undefined);
      vi.mocked(rm).mockResolvedValue(undefined);

      const mockGit = {
        clone: vi.fn().mockRejectedValue(new Error('Clone failed')),
      };

      vi.mocked(simpleGit).mockReturnValue(mockGit as any);

      await expect(
        cloneRepo({
          installationId: 12345,
          repoUrl: 'https://github.com/owner/repo',
        })
      ).rejects.toThrow();

      expect(rm).toHaveBeenCalled();
    });
  });

  describe('cleanupRepo', () => {
    it('should return false for unknown clone ID', async () => {
      const result = await cleanupRepo('unknown-id');
      expect(result).toBe(false);
    });

    it('should cleanup tracked clone', async () => {
      vi.mocked(getInstallationToken).mockResolvedValue('test-token');
      vi.mocked(mkdir).mockResolvedValue(undefined);
      vi.mocked(access).mockResolvedValue(undefined);
      vi.mocked(rm).mockResolvedValue(undefined);

      const mockGit = {
        clone: vi.fn().mockResolvedValue(undefined),
      };

      const mockRepoGit = {
        branchLocal: vi.fn().mockResolvedValue({ current: 'main' }),
      };

      vi.mocked(simpleGit)
        .mockReturnValueOnce(mockGit as any)
        .mockReturnValueOnce(mockRepoGit as any);

      const cloneResult = await cloneRepo({
        installationId: 12345,
        repoUrl: 'https://github.com/owner/repo',
      });

      expect(getClonePath(cloneResult.cloneId)).not.toBeNull();

      const cleanupResult = await cleanupRepo(cloneResult.cloneId);
      expect(cleanupResult).toBe(true);
      expect(getClonePath(cloneResult.cloneId)).toBeNull();
    });

    it('should handle already deleted directory', async () => {
      vi.mocked(getInstallationToken).mockResolvedValue('test-token');
      vi.mocked(mkdir).mockResolvedValue(undefined);
      vi.mocked(access).mockRejectedValue(new Error('ENOENT'));
      vi.mocked(rm).mockResolvedValue(undefined);

      const mockGit = {
        clone: vi.fn().mockResolvedValue(undefined),
      };

      const mockRepoGit = {
        branchLocal: vi.fn().mockResolvedValue({ current: 'main' }),
      };

      vi.mocked(simpleGit)
        .mockReturnValueOnce(mockGit as any)
        .mockReturnValueOnce(mockRepoGit as any);

      const cloneResult = await cloneRepo({
        installationId: 12345,
        repoUrl: 'https://github.com/owner/repo',
      });

      const cleanupResult = await cleanupRepo(cloneResult.cloneId);
      // Returns false because access throws, but still removes from tracking
      expect(cleanupResult).toBe(false);
      expect(getClonePath(cloneResult.cloneId)).toBeNull();
    });
  });

  describe('getTrackedClones', () => {
    it('should return empty array initially', () => {
      expect(getTrackedClones()).toEqual([]);
    });

    it('should return tracked clone IDs after cloning', async () => {
      vi.mocked(getInstallationToken).mockResolvedValue('test-token');
      vi.mocked(mkdir).mockResolvedValue(undefined);
      vi.mocked(rm).mockResolvedValue(undefined);

      const mockGit = {
        clone: vi.fn().mockResolvedValue(undefined),
      };

      const mockRepoGit = {
        branchLocal: vi.fn().mockResolvedValue({ current: 'main' }),
      };

      vi.mocked(simpleGit)
        .mockReturnValueOnce(mockGit as any)
        .mockReturnValueOnce(mockRepoGit as any);

      const result = await cloneRepo({
        installationId: 12345,
        repoUrl: 'https://github.com/owner/repo',
      });

      const tracked = getTrackedClones();
      expect(tracked).toContain(result.cloneId);
    });
  });

  describe('cleanupAllRepos', () => {
    it('should clean up all tracked clones', async () => {
      vi.mocked(getInstallationToken).mockResolvedValue('test-token');
      vi.mocked(mkdir).mockResolvedValue(undefined);
      vi.mocked(access).mockResolvedValue(undefined);
      vi.mocked(rm).mockResolvedValue(undefined);

      const mockGit = {
        clone: vi.fn().mockResolvedValue(undefined),
      };

      const mockRepoGit = {
        branchLocal: vi.fn().mockResolvedValue({ current: 'main' }),
      };

      // Clone two repos
      vi.mocked(simpleGit)
        .mockReturnValueOnce(mockGit as any)
        .mockReturnValueOnce(mockRepoGit as any)
        .mockReturnValueOnce(mockGit as any)
        .mockReturnValueOnce(mockRepoGit as any);

      await cloneRepo({
        installationId: 12345,
        repoUrl: 'https://github.com/owner/repo1',
      });

      await cloneRepo({
        installationId: 12345,
        repoUrl: 'https://github.com/owner/repo2',
      });

      expect(getTrackedClones().length).toBe(2);

      const cleanedCount = await cleanupAllRepos();
      expect(cleanedCount).toBe(2);
      expect(getTrackedClones().length).toBe(0);
    });
  });

  describe('GitCloneError', () => {
    it('should have correct properties', () => {
      const cause = new Error('Original error');
      const error = new GitCloneError('Clone failed', 'https://github.com/owner/repo', cause);

      expect(error.name).toBe('GitCloneError');
      expect(error.message).toBe('Clone failed');
      expect(error.repoUrl).toBe('https://github.com/owner/repo');
      expect(error.cause).toBe(cause);
    });
  });
});
