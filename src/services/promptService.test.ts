/**
 * Tests for Prompt service
 */

/* eslint-disable @typescript-eslint/no-unsafe-argument */
/* eslint-disable @typescript-eslint/no-explicit-any */
/* eslint-disable @typescript-eslint/no-unsafe-assignment */
/* eslint-disable @typescript-eslint/no-unsafe-member-access */
/* eslint-disable @typescript-eslint/no-unsafe-call */
/* eslint-disable @typescript-eslint/unbound-method */
/* eslint-disable @typescript-eslint/explicit-function-return-type */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  generatePrompt,
  storePromptInRunMetadata,
  StoryValidationError,
  type PromptContext,
} from './promptService.js';

// Mock the database
vi.mock('../db/index.js', () => ({
  getDb: vi.fn(),
}));

import { getDb } from '../db/index.js';

describe('promptService', () => {
  const mockProject = {
    id: 'project-uuid',
    orgId: 'org-uuid',
    name: 'Test Project',
    slug: 'test-project',
    description: 'A test project description',
    githubRepoUrl: 'https://github.com/test/repo',
    githubInstallationId: null,
    defaultBranch: 'main',
    defaultAgent: 'claude',
    status: 'active',
    createdAt: new Date(),
    updatedAt: new Date(),
  };

  const mockPrdContent = {
    version: 1,
    project: 'Test Project',
    overview: 'Test overview',
    goals: ['Goal 1', 'Goal 2'],
    qualityGates: ['npm run test', 'npm run lint'],
    stories: [
      {
        id: 'US-001',
        title: 'Test Story 1',
        status: 'open',
        description: 'Description for story 1',
        acceptanceCriteria: ['AC 1', 'AC 2'],
        dependsOn: [],
      },
    ],
  };

  const mockPrd = {
    id: 'prd-uuid',
    projectId: 'project-uuid',
    version: 1,
    content: mockPrdContent,
    createdAt: new Date(),
    updatedAt: new Date(),
  };

  const mockStory = {
    id: 'story-uuid',
    prdId: 'prd-uuid',
    storyId: 'US-001',
    title: 'Test Story 1',
    description: 'Description for story 1',
    status: 'open',
    dependsOn: [],
    acceptanceCriteria: ['AC 1', 'AC 2'],
    completedAt: null,
    createdAt: new Date(),
  };

  const mockRun = {
    id: 'run-uuid',
    projectId: 'project-uuid',
    storyId: 'story-uuid',
    status: 'pending',
    agent: 'claude',
    startedAt: null,
    completedAt: null,
    durationMs: null,
    tokensUsed: null,
    cost: null,
    commitSha: null,
    errorMessage: null,
    metadata: {},
    createdAt: new Date(),
  };

  const mockRecentRuns = [
    {
      id: 'run-1',
      status: 'success',
      storyId: 'story-1',
      completedAt: new Date(),
      commitSha: 'abc1234',
      errorMessage: null,
    },
    {
      id: 'run-2',
      status: 'failed',
      storyId: 'story-2',
      completedAt: new Date(),
      commitSha: null,
      errorMessage: 'Build failed',
    },
  ];

  let mockDbSelect: any;
  let mockDbUpdate: any;
  let mockDbFrom: any;
  let mockDbWhere: any;
  let mockDbOrderBy: any;
  let mockDbLimit: any;
  let mockDbSet: any;

  beforeEach(() => {
    vi.clearAllMocks();

    mockDbLimit = vi.fn();
    mockDbOrderBy = vi.fn().mockReturnValue({ limit: mockDbLimit });
    mockDbWhere = vi.fn().mockReturnValue({
      orderBy: mockDbOrderBy,
      limit: mockDbLimit,
    });
    mockDbFrom = vi.fn().mockReturnValue({
      where: mockDbWhere,
      orderBy: mockDbOrderBy,
    });
    mockDbSelect = vi.fn().mockReturnValue({ from: mockDbFrom });
    mockDbSet = vi.fn().mockReturnValue({
      where: vi.fn().mockResolvedValue(undefined),
    });
    mockDbUpdate = vi.fn().mockReturnValue({ set: mockDbSet });

    vi.mocked(getDb).mockReturnValue({
      select: mockDbSelect,
      update: mockDbUpdate,
    } as any);
  });

  describe('generatePrompt', () => {
    it('should generate a prompt with all required context', async () => {
      // Setup mocks for the query sequence
      // 1. Get project
      mockDbWhere.mockReturnValueOnce({
        limit: vi.fn().mockResolvedValue([mockProject]),
      });
      // 2. Get current PRD
      mockDbWhere.mockReturnValueOnce({
        orderBy: vi.fn().mockReturnValue({
          limit: vi.fn().mockResolvedValue([mockPrd]),
        }),
      });
      // 3. Get story by UUID
      mockDbWhere.mockReturnValueOnce({
        limit: vi.fn().mockResolvedValue([mockStory]),
      });
      // 4. Get recent runs
      mockDbWhere.mockReturnValueOnce({
        orderBy: vi.fn().mockReturnValue({
          limit: vi.fn().mockResolvedValue(mockRecentRuns),
        }),
      });

      const context: PromptContext = {
        runId: 'run-uuid',
        projectId: 'project-uuid',
        storyId: 'story-uuid',
        repoRoot: '/workspace',
        iteration: 1,
        noCommit: false,
      };

      const result = await generatePrompt(context);

      // Verify prompt content
      expect(result.prompt).toContain('# Build');
      expect(result.prompt).toContain('US-001');
      expect(result.prompt).toContain('Test Story 1');
      expect(result.prompt).toContain('AC 1');
      expect(result.prompt).toContain('AC 2');
      expect(result.prompt).toContain('npm run test');
      expect(result.prompt).toContain('npm run lint');
      expect(result.prompt).toContain('/workspace');
      expect(result.prompt).toContain('run-uuid');

      // Verify metadata
      expect(result.metadata.runId).toBe('run-uuid');
      expect(result.metadata.storyId).toBe('US-001');
      expect(result.metadata.storyTitle).toBe('Test Story 1');
      expect(result.metadata.projectName).toBe('Test Project');
      expect(result.metadata.qualityGates).toEqual(['npm run test', 'npm run lint']);
      expect(result.metadata.generatedAt).toBeDefined();
    });

    it('should throw StoryValidationError when project not found', async () => {
      mockDbWhere.mockReturnValue({
        limit: vi.fn().mockResolvedValue([]),
      });

      const context: PromptContext = {
        runId: 'run-uuid',
        projectId: 'non-existent',
        storyId: 'story-uuid',
      };

      await expect(generatePrompt(context)).rejects.toThrow(StoryValidationError);
      await expect(generatePrompt(context)).rejects.toThrow('Project not found');
    });

    it('should throw StoryValidationError when storyId is null', async () => {
      // Mock project found
      mockDbWhere.mockReturnValueOnce({
        limit: vi.fn().mockResolvedValue([mockProject]),
      });
      // Mock PRD found
      mockDbWhere.mockReturnValueOnce({
        orderBy: vi.fn().mockReturnValue({
          limit: vi.fn().mockResolvedValue([mockPrd]),
        }),
      });

      const context: PromptContext = {
        runId: 'run-uuid',
        projectId: 'project-uuid',
        storyId: null,
      };

      await expect(generatePrompt(context)).rejects.toThrow(
        'Missing story ID - cannot generate prompt without a story'
      );
    });

    it('should throw StoryValidationError when story not found', async () => {
      // Mock project found
      mockDbWhere.mockReturnValueOnce({
        limit: vi.fn().mockResolvedValue([mockProject]),
      });
      // Mock PRD found
      mockDbWhere.mockReturnValueOnce({
        orderBy: vi.fn().mockReturnValue({
          limit: vi.fn().mockResolvedValue([mockPrd]),
        }),
      });
      // Mock story not found
      mockDbWhere.mockReturnValueOnce({
        limit: vi.fn().mockResolvedValue([]),
      });

      const context: PromptContext = {
        runId: 'run-uuid',
        projectId: 'project-uuid',
        storyId: 'non-existent-story',
      };

      await expect(generatePrompt(context)).rejects.toThrow('Story not found');
    });

    it('should throw StoryValidationError when story is missing required fields', async () => {
      const invalidStory = {
        id: 'story-uuid',
        prdId: 'prd-uuid',
        storyId: '', // Empty storyId
        title: '', // Empty title
        description: null,
        status: 'open',
        dependsOn: null,
        acceptanceCriteria: null,
        completedAt: null,
        createdAt: new Date(),
      };

      // Mock project found
      mockDbWhere.mockReturnValueOnce({
        limit: vi.fn().mockResolvedValue([mockProject]),
      });
      // Mock PRD found
      mockDbWhere.mockReturnValueOnce({
        orderBy: vi.fn().mockReturnValue({
          limit: vi.fn().mockResolvedValue([mockPrd]),
        }),
      });
      // Mock invalid story
      mockDbWhere.mockReturnValueOnce({
        limit: vi.fn().mockResolvedValue([invalidStory]),
      });

      const context: PromptContext = {
        runId: 'run-uuid',
        projectId: 'project-uuid',
        storyId: 'story-uuid',
      };

      await expect(generatePrompt(context)).rejects.toThrow(
        'Story is missing required fields'
      );
    });

    it('should use default quality gates when none in PRD', async () => {
      const prdWithoutGates = {
        ...mockPrd,
        content: { ...mockPrdContent, qualityGates: undefined },
      };

      // Mock project found
      mockDbWhere.mockReturnValueOnce({
        limit: vi.fn().mockResolvedValue([mockProject]),
      });
      // Mock PRD without quality gates
      mockDbWhere.mockReturnValueOnce({
        orderBy: vi.fn().mockReturnValue({
          limit: vi.fn().mockResolvedValue([prdWithoutGates]),
        }),
      });
      // Mock story found
      mockDbWhere.mockReturnValueOnce({
        limit: vi.fn().mockResolvedValue([mockStory]),
      });
      // Mock recent runs
      mockDbWhere.mockReturnValueOnce({
        orderBy: vi.fn().mockReturnValue({
          limit: vi.fn().mockResolvedValue([]),
        }),
      });

      const context: PromptContext = {
        runId: 'run-uuid',
        projectId: 'project-uuid',
        storyId: 'story-uuid',
      };

      const result = await generatePrompt(context);

      expect(result.metadata.qualityGates).toEqual([
        'npm run test',
        'npm run lint',
        'npm run typecheck',
        'npm run build',
      ]);
    });

    it('should include recent progress in the prompt', async () => {
      // Mock project found
      mockDbWhere.mockReturnValueOnce({
        limit: vi.fn().mockResolvedValue([mockProject]),
      });
      // Mock PRD found
      mockDbWhere.mockReturnValueOnce({
        orderBy: vi.fn().mockReturnValue({
          limit: vi.fn().mockResolvedValue([mockPrd]),
        }),
      });
      // Mock story found
      mockDbWhere.mockReturnValueOnce({
        limit: vi.fn().mockResolvedValue([mockStory]),
      });
      // Mock recent runs
      mockDbWhere.mockReturnValueOnce({
        orderBy: vi.fn().mockReturnValue({
          limit: vi.fn().mockResolvedValue(mockRecentRuns),
        }),
      });

      const context: PromptContext = {
        runId: 'run-uuid',
        projectId: 'project-uuid',
        storyId: 'story-uuid',
      };

      const result = await generatePrompt(context);

      expect(result.prompt).toContain('Recent Progress from Previous Runs');
      expect(result.prompt).toContain('abc1234'); // commit sha from successful run
      expect(result.prompt).toContain('Build failed'); // error message from failed run
    });

    it('should include story dependencies in the prompt', async () => {
      const storyWithDeps = {
        ...mockStory,
        dependsOn: ['US-002', 'US-003'],
      };

      // Mock project found
      mockDbWhere.mockReturnValueOnce({
        limit: vi.fn().mockResolvedValue([mockProject]),
      });
      // Mock PRD found
      mockDbWhere.mockReturnValueOnce({
        orderBy: vi.fn().mockReturnValue({
          limit: vi.fn().mockResolvedValue([mockPrd]),
        }),
      });
      // Mock story with dependencies
      mockDbWhere.mockReturnValueOnce({
        limit: vi.fn().mockResolvedValue([storyWithDeps]),
      });
      // Mock recent runs
      mockDbWhere.mockReturnValueOnce({
        orderBy: vi.fn().mockReturnValue({
          limit: vi.fn().mockResolvedValue([]),
        }),
      });

      const context: PromptContext = {
        runId: 'run-uuid',
        projectId: 'project-uuid',
        storyId: 'story-uuid',
      };

      const result = await generatePrompt(context);

      expect(result.prompt).toContain('Depends on: US-002, US-003');
    });

    it('should work without PRD (use defaults)', async () => {
      // Mock project found
      mockDbWhere.mockReturnValueOnce({
        limit: vi.fn().mockResolvedValue([mockProject]),
      });
      // Mock PRD not found
      mockDbWhere.mockReturnValueOnce({
        orderBy: vi.fn().mockReturnValue({
          limit: vi.fn().mockResolvedValue([]),
        }),
      });
      // Mock story found
      mockDbWhere.mockReturnValueOnce({
        limit: vi.fn().mockResolvedValue([mockStory]),
      });
      // Mock recent runs
      mockDbWhere.mockReturnValueOnce({
        orderBy: vi.fn().mockReturnValue({
          limit: vi.fn().mockResolvedValue([]),
        }),
      });

      const context: PromptContext = {
        runId: 'run-uuid',
        projectId: 'project-uuid',
        storyId: 'story-uuid',
      };

      const result = await generatePrompt(context);

      expect(result.prompt).toContain('# Build');
      expect(result.prompt).toContain('US-001');
      expect(result.metadata.qualityGates).toEqual([
        'npm run test',
        'npm run lint',
        'npm run typecheck',
        'npm run build',
      ]);
    });
  });

  describe('storePromptInRunMetadata', () => {
    it('should store prompt in run metadata', async () => {
      // Mock run found
      mockDbWhere.mockReturnValueOnce({
        limit: vi.fn().mockResolvedValue([mockRun]),
      });

      const generatedPrompt = {
        prompt: '# Build\n...',
        metadata: {
          runId: 'run-uuid',
          storyId: 'US-001',
          storyTitle: 'Test Story',
          projectName: 'Test Project',
          qualityGates: ['npm run test'],
          generatedAt: new Date().toISOString(),
        },
      };

      await storePromptInRunMetadata('run-uuid', generatedPrompt);

      expect(mockDbUpdate).toHaveBeenCalled();
      expect(mockDbSet).toHaveBeenCalled();
    });

    it('should preserve existing metadata when storing prompt', async () => {
      const runWithMetadata = {
        ...mockRun,
        metadata: { existingKey: 'existingValue' },
      };

      // Mock run found
      mockDbWhere.mockReturnValueOnce({
        limit: vi.fn().mockResolvedValue([runWithMetadata]),
      });

      const generatedPrompt = {
        prompt: '# Build\n...',
        metadata: {
          runId: 'run-uuid',
          storyId: 'US-001',
          storyTitle: 'Test Story',
          projectName: 'Test Project',
          qualityGates: ['npm run test'],
          generatedAt: new Date().toISOString(),
        },
      };

      await storePromptInRunMetadata('run-uuid', generatedPrompt);

      expect(mockDbUpdate).toHaveBeenCalled();
    });

    it('should throw error when run not found', async () => {
      // Mock run not found
      mockDbWhere.mockReturnValueOnce({
        limit: vi.fn().mockResolvedValue([]),
      });

      const generatedPrompt = {
        prompt: '# Build\n...',
        metadata: {
          runId: 'run-uuid',
          storyId: 'US-001',
          storyTitle: 'Test Story',
          projectName: 'Test Project',
          qualityGates: ['npm run test'],
          generatedAt: new Date().toISOString(),
        },
      };

      await expect(
        storePromptInRunMetadata('non-existent', generatedPrompt)
      ).rejects.toThrow('Run not found');
    });
  });

  describe('StoryValidationError', () => {
    it('should have correct properties', () => {
      const error = new StoryValidationError('Test error');

      expect(error.name).toBe('StoryValidationError');
      expect(error.code).toBe('STORY_VALIDATION_ERROR');
      expect(error.message).toBe('Test error');
    });
  });
});
