/**
 * Tests for Git Commit Service
 */

/* eslint-disable @typescript-eslint/no-explicit-any */
/* eslint-disable @typescript-eslint/no-unsafe-argument */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  generateCommitMessage,
  GitCommitError,
} from './gitCommitService.js';

// Mock simple-git
vi.mock('simple-git', () => ({
  simpleGit: vi.fn(),
}));

// Mock githubService
vi.mock('./githubService.js', () => ({
  getInstallationToken: vi.fn(),
}));

// Mock gitCloneService
vi.mock('./gitCloneService.js', () => ({
  parseGitHubUrl: vi.fn().mockReturnValue({ owner: 'test-owner', repo: 'test-repo' }),
}));

import { simpleGit } from 'simple-git';
import { getInstallationToken } from './githubService.js';

describe('gitCommitService', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe('generateCommitMessage', () => {
    it('should generate a conventional commit message', () => {
      const message = generateCommitMessage('US-001', 'Add user authentication');

      expect(message).toContain('feat(US-001): Add user authentication');
      expect(message).toContain('Automated commit by Otto Cloud agent');
      expect(message).toContain('Story: US-001');
    });

    it('should clean up multi-line titles', () => {
      const message = generateCommitMessage('US-002', 'Fix bug\nin\nthe system');

      expect(message).toContain('feat(US-002): Fix bug in the system');
    });

    it('should clean up extra whitespace in titles', () => {
      const message = generateCommitMessage('US-003', '  Trim   whitespace  ');

      expect(message).toContain('feat(US-003): Trim whitespace');
    });
  });

  describe('GitCommitError', () => {
    it('should have correct properties', () => {
      const cause = new Error('Original error');
      const error = new GitCommitError('Failed to commit', 'commit', cause);

      expect(error.name).toBe('GitCommitError');
      expect(error.message).toBe('Failed to commit');
      expect(error.operation).toBe('commit');
      expect(error.cause).toBe(cause);
    });

    it('should work without a cause', () => {
      const error = new GitCommitError('Failed to push', 'push');

      expect(error.name).toBe('GitCommitError');
      expect(error.message).toBe('Failed to push');
      expect(error.operation).toBe('push');
      expect(error.cause).toBeUndefined();
    });
  });

  describe('hasChangesToCommit', () => {
    it('should return true when there are modified files', async () => {
      const { hasChangesToCommit } = await import('./gitCommitService.js');

      const mockGit = {
        status: vi.fn().mockResolvedValue({
          modified: ['file.txt'],
          created: [],
          deleted: [],
          renamed: [],
          not_added: [],
        }),
      };

      vi.mocked(simpleGit).mockReturnValue(mockGit as any);

      const result = await hasChangesToCommit('/repo/path');
      expect(result).toBe(true);
    });

    it('should return true when there are created files', async () => {
      const { hasChangesToCommit } = await import('./gitCommitService.js');

      const mockGit = {
        status: vi.fn().mockResolvedValue({
          modified: [],
          created: ['new-file.txt'],
          deleted: [],
          renamed: [],
          not_added: [],
        }),
      };

      vi.mocked(simpleGit).mockReturnValue(mockGit as any);

      const result = await hasChangesToCommit('/repo/path');
      expect(result).toBe(true);
    });

    it('should return true when there are untracked files', async () => {
      const { hasChangesToCommit } = await import('./gitCommitService.js');

      const mockGit = {
        status: vi.fn().mockResolvedValue({
          modified: [],
          created: [],
          deleted: [],
          renamed: [],
          not_added: ['untracked.txt'],
        }),
      };

      vi.mocked(simpleGit).mockReturnValue(mockGit as any);

      const result = await hasChangesToCommit('/repo/path');
      expect(result).toBe(true);
    });

    it('should return false when there are no changes', async () => {
      const { hasChangesToCommit } = await import('./gitCommitService.js');

      const mockGit = {
        status: vi.fn().mockResolvedValue({
          modified: [],
          created: [],
          deleted: [],
          renamed: [],
          not_added: [],
        }),
      };

      vi.mocked(simpleGit).mockReturnValue(mockGit as any);

      const result = await hasChangesToCommit('/repo/path');
      expect(result).toBe(false);
    });
  });

  describe('stageAllChanges', () => {
    it('should stage all changes and return count', async () => {
      const { stageAllChanges } = await import('./gitCommitService.js');

      const mockGit = {
        add: vi.fn().mockResolvedValue(undefined),
        status: vi.fn().mockResolvedValue({
          staged: ['file1.txt', 'file2.txt'],
          created: [],
        }),
      };

      vi.mocked(simpleGit).mockReturnValue(mockGit as any);

      const count = await stageAllChanges('/repo/path');
      expect(mockGit.add).toHaveBeenCalledWith('-A');
      expect(count).toBe(2);
    });

    it('should throw GitCommitError on failure', async () => {
      const { stageAllChanges } = await import('./gitCommitService.js');

      const mockGit = {
        add: vi.fn().mockRejectedValue(new Error('Stage failed')),
      };

      vi.mocked(simpleGit).mockReturnValue(mockGit as any);

      await expect(stageAllChanges('/repo/path')).rejects.toThrow(GitCommitError);
      await expect(stageAllChanges('/repo/path')).rejects.toThrow('Failed to stage changes');
    });
  });

  describe('createCommit', () => {
    it('should create a commit and return SHA', async () => {
      const { createCommit } = await import('./gitCommitService.js');

      const mockGit = {
        addConfig: vi.fn().mockResolvedValue(undefined),
        commit: vi.fn().mockResolvedValue({ commit: 'abc123def456' }),
      };

      vi.mocked(simpleGit).mockReturnValue(mockGit as any);

      const sha = await createCommit('/repo/path', 'Test commit');

      expect(mockGit.addConfig).toHaveBeenCalledWith('user.email', 'otto-cloud@otto.cloud', false, 'local');
      expect(mockGit.addConfig).toHaveBeenCalledWith('user.name', 'Otto Cloud', false, 'local');
      expect(mockGit.commit).toHaveBeenCalledWith('Test commit');
      expect(sha).toBe('abc123def456');
    });

    it('should throw GitCommitError when commit fails', async () => {
      const { createCommit } = await import('./gitCommitService.js');

      const mockGit = {
        addConfig: vi.fn().mockResolvedValue(undefined),
        commit: vi.fn().mockRejectedValue(new Error('Commit failed')),
      };

      vi.mocked(simpleGit).mockReturnValue(mockGit as any);

      await expect(createCommit('/repo/path', 'Test commit')).rejects.toThrow(GitCommitError);
    });
  });

  describe('pushChanges', () => {
    it('should push changes with authenticated URL', async () => {
      const { pushChanges } = await import('./gitCommitService.js');

      vi.mocked(getInstallationToken).mockResolvedValue('test-token');

      const mockGit = {
        remote: vi.fn().mockResolvedValue(undefined),
        push: vi.fn().mockResolvedValue(undefined),
      };

      vi.mocked(simpleGit).mockReturnValue(mockGit as any);

      await pushChanges('/repo/path', 12345, 'https://github.com/owner/repo', 'main');

      expect(getInstallationToken).toHaveBeenCalledWith(12345);
      expect(mockGit.remote).toHaveBeenCalledWith([
        'set-url',
        'origin',
        expect.stringContaining('x-access-token:test-token'),
      ]);
      expect(mockGit.push).toHaveBeenCalledWith('origin', 'main');
    });

    it('should throw GitCommitError on push failure', async () => {
      const { pushChanges } = await import('./gitCommitService.js');

      vi.mocked(getInstallationToken).mockResolvedValue('test-token');

      const mockGit = {
        remote: vi.fn().mockResolvedValue(undefined),
        push: vi.fn().mockRejectedValue(new Error('Push failed')),
      };

      vi.mocked(simpleGit).mockReturnValue(mockGit as any);

      await expect(
        pushChanges('/repo/path', 12345, 'https://github.com/owner/repo', 'main')
      ).rejects.toThrow(GitCommitError);
    });
  });

  describe('rollbackChanges', () => {
    it('should rollback all changes', async () => {
      const { rollbackChanges } = await import('./gitCommitService.js');

      const mockGit = {
        checkout: vi.fn().mockResolvedValue(undefined),
        reset: vi.fn().mockResolvedValue(undefined),
        clean: vi.fn().mockResolvedValue(undefined),
      };

      vi.mocked(simpleGit).mockReturnValue(mockGit as any);

      await rollbackChanges('/repo/path');

      expect(mockGit.checkout).toHaveBeenCalledWith(['--', '.']);
      expect(mockGit.reset).toHaveBeenCalledWith(['HEAD']);
      expect(mockGit.clean).toHaveBeenCalledWith('fd');
    });

    it('should throw GitCommitError on rollback failure', async () => {
      const { rollbackChanges } = await import('./gitCommitService.js');

      const mockGit = {
        checkout: vi.fn().mockRejectedValue(new Error('Rollback failed')),
      };

      vi.mocked(simpleGit).mockReturnValue(mockGit as any);

      await expect(rollbackChanges('/repo/path')).rejects.toThrow(GitCommitError);
    });
  });
});
