/**
 * Tests for Run service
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
  listRuns,
  getRunById,
  getRunByIdInProject,
  createRun,
  getNextOpenStory,
  storyExistsInProject,
  isValidAgent,
  isValidRunStatus,
} from './runService.js';

// Mock the database
vi.mock('../db/index.js', () => ({
  getDb: vi.fn(),
}));

// Mock the run queue
vi.mock('../queues/runQueue.js', () => ({
  enqueueRunJob: vi.fn().mockResolvedValue('job-id'),
}));

import { getDb } from '../db/index.js';
import { enqueueRunJob } from '../queues/runQueue.js';

describe('Run service', () => {
  const mockRun = {
    id: 'run-uuid',
    projectId: 'project-uuid',
    storyId: 'story-uuid',
    status: 'pending' as const,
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

  const mockAuditContext = {
    userId: 'user-uuid',
    orgId: 'org-uuid',
    ipAddress: '127.0.0.1',
  };

  let mockDbSelect: any;
  let mockDbInsert: any;
  let mockDbFrom: any;
  let mockDbWhere: any;
  let mockDbOrderBy: any;
  let mockDbLimit: any;
  let mockDbOffset: any;
  let mockDbValues: any;
  let mockDbReturning: any;

  beforeEach(() => {
    vi.clearAllMocks();

    mockDbReturning = vi.fn().mockResolvedValue([mockRun]);
    mockDbValues = vi.fn().mockReturnValue({ returning: mockDbReturning });
    mockDbOffset = vi.fn().mockResolvedValue([mockRun]);
    mockDbLimit = vi.fn().mockReturnValue({ offset: mockDbOffset });
    mockDbOrderBy = vi.fn().mockReturnValue({ limit: mockDbLimit });
    mockDbWhere = vi.fn().mockReturnValue({
      orderBy: mockDbOrderBy,
      limit: vi.fn().mockResolvedValue([mockRun]),
    });
    mockDbFrom = vi.fn().mockReturnValue({
      where: mockDbWhere,
      orderBy: mockDbOrderBy,
    });
    mockDbSelect = vi.fn().mockReturnValue({ from: mockDbFrom });
    mockDbInsert = vi.fn().mockReturnValue({ values: mockDbValues });

    vi.mocked(getDb).mockReturnValue({
      select: mockDbSelect,
      insert: mockDbInsert,
    } as any);
  });

  describe('isValidAgent', () => {
    it('should return true for valid agents', () => {
      expect(isValidAgent('claude')).toBe(true);
      expect(isValidAgent('openai')).toBe(true);
    });

    it('should return false for invalid agents', () => {
      expect(isValidAgent('gpt')).toBe(false);
      expect(isValidAgent('')).toBe(false);
      expect(isValidAgent(null)).toBe(false);
      expect(isValidAgent(undefined)).toBe(false);
      expect(isValidAgent(123)).toBe(false);
    });
  });

  describe('isValidRunStatus', () => {
    it('should return true for valid statuses', () => {
      expect(isValidRunStatus('pending')).toBe(true);
      expect(isValidRunStatus('running')).toBe(true);
      expect(isValidRunStatus('success')).toBe(true);
      expect(isValidRunStatus('failed')).toBe(true);
      expect(isValidRunStatus('cancelled')).toBe(true);
    });

    it('should return false for invalid statuses', () => {
      expect(isValidRunStatus('invalid')).toBe(false);
      expect(isValidRunStatus('')).toBe(false);
      expect(isValidRunStatus(null)).toBe(false);
      expect(isValidRunStatus(undefined)).toBe(false);
    });
  });

  describe('listRuns', () => {
    it('should list runs with default pagination', async () => {
      const countResult = [{ value: 1 }];
      mockDbWhere
        .mockReturnValueOnce({
          orderBy: vi.fn().mockReturnValue({
            limit: vi.fn().mockReturnValue({
              offset: vi.fn().mockResolvedValue([mockRun]),
            }),
          }),
        })
        .mockReturnValueOnce(countResult);

      const result = await listRuns({ projectId: 'project-uuid' });

      expect(result.runs).toHaveLength(1);
      expect(result.total).toBe(1);
      expect(result.limit).toBe(20);
      expect(result.offset).toBe(0);
    });

    it('should list runs with custom pagination', async () => {
      const countResult = [{ value: 50 }];
      mockDbWhere
        .mockReturnValueOnce({
          orderBy: vi.fn().mockReturnValue({
            limit: vi.fn().mockReturnValue({
              offset: vi.fn().mockResolvedValue([mockRun]),
            }),
          }),
        })
        .mockReturnValueOnce(countResult);

      const result = await listRuns({
        projectId: 'project-uuid',
        limit: 10,
        offset: 20,
      });

      expect(result.limit).toBe(10);
      expect(result.offset).toBe(20);
    });

    it('should filter by status when provided', async () => {
      const countResult = [{ value: 1 }];
      mockDbWhere
        .mockReturnValueOnce({
          orderBy: vi.fn().mockReturnValue({
            limit: vi.fn().mockReturnValue({
              offset: vi.fn().mockResolvedValue([mockRun]),
            }),
          }),
        })
        .mockReturnValueOnce(countResult);

      const result = await listRuns({
        projectId: 'project-uuid',
        status: 'pending',
      });

      expect(result.runs).toHaveLength(1);
    });
  });

  describe('getRunById', () => {
    it('should return run when found', async () => {
      mockDbWhere.mockReturnValue({
        limit: vi.fn().mockResolvedValue([mockRun]),
      });

      const result = await getRunById('run-uuid');

      expect(result).toEqual(mockRun);
    });

    it('should return null when not found', async () => {
      mockDbWhere.mockReturnValue({
        limit: vi.fn().mockResolvedValue([]),
      });

      const result = await getRunById('non-existent');

      expect(result).toBeNull();
    });
  });

  describe('getRunByIdInProject', () => {
    it('should return run when found in project', async () => {
      mockDbWhere.mockReturnValue({
        limit: vi.fn().mockResolvedValue([mockRun]),
      });

      const result = await getRunByIdInProject('run-uuid', 'project-uuid');

      expect(result).toEqual(mockRun);
    });

    it('should return null when not found in project', async () => {
      mockDbWhere.mockReturnValue({
        limit: vi.fn().mockResolvedValue([]),
      });

      const result = await getRunByIdInProject('run-uuid', 'different-project');

      expect(result).toBeNull();
    });
  });

  describe('getNextOpenStory', () => {
    it('should return null when no PRD exists', async () => {
      mockDbWhere.mockReturnValue({
        orderBy: vi.fn().mockReturnValue({
          limit: vi.fn().mockResolvedValue([]),
        }),
      });

      const result = await getNextOpenStory('project-uuid');

      expect(result).toBeNull();
    });

    it('should return first open story with no dependencies', async () => {
      // Mock PRD query
      mockDbWhere
        .mockReturnValueOnce({
          orderBy: vi.fn().mockReturnValue({
            limit: vi.fn().mockResolvedValue([{ id: 'prd-uuid' }]),
          }),
        })
        // Mock stories query
        .mockReturnValueOnce({
          orderBy: vi.fn().mockResolvedValue([
            {
              id: 'story-1',
              storyId: 'US-001',
              status: 'open',
              dependsOn: null,
            },
          ]),
        });

      const result = await getNextOpenStory('project-uuid');

      expect(result).toBe('story-1');
    });

    it('should skip stories with unmet dependencies', async () => {
      mockDbWhere
        .mockReturnValueOnce({
          orderBy: vi.fn().mockReturnValue({
            limit: vi.fn().mockResolvedValue([{ id: 'prd-uuid' }]),
          }),
        })
        .mockReturnValueOnce({
          orderBy: vi.fn().mockResolvedValue([
            {
              id: 'story-1',
              storyId: 'US-001',
              status: 'open',
              dependsOn: ['US-002'],
            },
            {
              id: 'story-2',
              storyId: 'US-002',
              status: 'open',
              dependsOn: null,
            },
          ]),
        });

      const result = await getNextOpenStory('project-uuid');

      // Should return story-2 since story-1 depends on US-002 which is not done
      expect(result).toBe('story-2');
    });

    it('should return story with all dependencies done', async () => {
      mockDbWhere
        .mockReturnValueOnce({
          orderBy: vi.fn().mockReturnValue({
            limit: vi.fn().mockResolvedValue([{ id: 'prd-uuid' }]),
          }),
        })
        .mockReturnValueOnce({
          orderBy: vi.fn().mockResolvedValue([
            {
              id: 'story-1',
              storyId: 'US-001',
              status: 'done',
              dependsOn: null,
            },
            {
              id: 'story-2',
              storyId: 'US-002',
              status: 'open',
              dependsOn: ['US-001'],
            },
          ]),
        });

      const result = await getNextOpenStory('project-uuid');

      expect(result).toBe('story-2');
    });

    it('should return null when all stories are done or blocked', async () => {
      mockDbWhere
        .mockReturnValueOnce({
          orderBy: vi.fn().mockReturnValue({
            limit: vi.fn().mockResolvedValue([{ id: 'prd-uuid' }]),
          }),
        })
        .mockReturnValueOnce({
          orderBy: vi.fn().mockResolvedValue([
            {
              id: 'story-1',
              storyId: 'US-001',
              status: 'done',
              dependsOn: null,
            },
            {
              id: 'story-2',
              storyId: 'US-002',
              status: 'done',
              dependsOn: ['US-001'],
            },
          ]),
        });

      const result = await getNextOpenStory('project-uuid');

      expect(result).toBeNull();
    });
  });

  describe('storyExistsInProject', () => {
    it('should return false when no PRD exists', async () => {
      mockDbWhere.mockReturnValue({
        orderBy: vi.fn().mockReturnValue({
          limit: vi.fn().mockResolvedValue([]),
        }),
      });

      const result = await storyExistsInProject('story-uuid', 'project-uuid');

      expect(result).toBe(false);
    });

    it('should return true when story exists in project', async () => {
      mockDbWhere
        .mockReturnValueOnce({
          orderBy: vi.fn().mockReturnValue({
            limit: vi.fn().mockResolvedValue([{ id: 'prd-uuid' }]),
          }),
        })
        .mockReturnValueOnce({
          limit: vi.fn().mockResolvedValue([{ id: 'story-uuid' }]),
        });

      const result = await storyExistsInProject('story-uuid', 'project-uuid');

      expect(result).toBe(true);
    });

    it('should return false when story does not exist', async () => {
      mockDbWhere
        .mockReturnValueOnce({
          orderBy: vi.fn().mockReturnValue({
            limit: vi.fn().mockResolvedValue([{ id: 'prd-uuid' }]),
          }),
        })
        .mockReturnValueOnce({
          limit: vi.fn().mockResolvedValue([]),
        });

      const result = await storyExistsInProject('non-existent', 'project-uuid');

      expect(result).toBe(false);
    });
  });

  describe('createRun', () => {
    it('should create run with auto-selected story', async () => {
      // Mock getNextOpenStory flow
      mockDbWhere
        .mockReturnValueOnce({
          orderBy: vi.fn().mockReturnValue({
            limit: vi.fn().mockResolvedValue([{ id: 'prd-uuid' }]),
          }),
        })
        .mockReturnValueOnce({
          orderBy: vi.fn().mockResolvedValue([
            { id: 'story-uuid', storyId: 'US-001', status: 'open', dependsOn: null },
          ]),
        });

      const result = await createRun(
        { projectId: 'project-uuid' },
        'claude',
        mockAuditContext
      );

      expect(result).toEqual(mockRun);
      expect(mockDbInsert).toHaveBeenCalled();
    });

    it('should throw when no open stories available', async () => {
      mockDbWhere.mockReturnValue({
        orderBy: vi.fn().mockReturnValue({
          limit: vi.fn().mockResolvedValue([]),
        }),
      });

      await expect(
        createRun({ projectId: 'project-uuid' }, 'claude', mockAuditContext)
      ).rejects.toThrow('No open stories available for this project');
    });

    it('should create run with specified storyId', async () => {
      // Mock storyExistsInProject flow
      mockDbWhere
        .mockReturnValueOnce({
          orderBy: vi.fn().mockReturnValue({
            limit: vi.fn().mockResolvedValue([{ id: 'prd-uuid' }]),
          }),
        })
        .mockReturnValueOnce({
          limit: vi.fn().mockResolvedValue([{ id: 'specific-story' }]),
        });

      const result = await createRun(
        { projectId: 'project-uuid', storyId: 'specific-story' },
        'claude',
        mockAuditContext
      );

      expect(result).toEqual(mockRun);
    });

    it('should throw when specified story not found', async () => {
      mockDbWhere
        .mockReturnValueOnce({
          orderBy: vi.fn().mockReturnValue({
            limit: vi.fn().mockResolvedValue([{ id: 'prd-uuid' }]),
          }),
        })
        .mockReturnValueOnce({
          limit: vi.fn().mockResolvedValue([]),
        });

      await expect(
        createRun(
          { projectId: 'project-uuid', storyId: 'non-existent' },
          'claude',
          mockAuditContext
        )
      ).rejects.toThrow('Story not found in project');
    });

    it('should use specified agent over default', async () => {
      mockDbWhere
        .mockReturnValueOnce({
          orderBy: vi.fn().mockReturnValue({
            limit: vi.fn().mockResolvedValue([{ id: 'prd-uuid' }]),
          }),
        })
        .mockReturnValueOnce({
          orderBy: vi.fn().mockResolvedValue([
            { id: 'story-uuid', storyId: 'US-001', status: 'open', dependsOn: null },
          ]),
        });

      mockDbReturning.mockResolvedValue([{ ...mockRun, agent: 'openai' }]);

      const result = await createRun(
        { projectId: 'project-uuid', agent: 'openai' },
        'claude',
        mockAuditContext
      );

      expect(result.agent).toBe('openai');
    });

    it('should queue job when run is created', async () => {
      // Mock getNextOpenStory flow
      mockDbWhere
        .mockReturnValueOnce({
          orderBy: vi.fn().mockReturnValue({
            limit: vi.fn().mockResolvedValue([{ id: 'prd-uuid' }]),
          }),
        })
        .mockReturnValueOnce({
          orderBy: vi.fn().mockResolvedValue([
            { id: 'story-uuid', storyId: 'US-001', status: 'open', dependsOn: null },
          ]),
        });

      await createRun({ projectId: 'project-uuid' }, 'claude', mockAuditContext);

      expect(enqueueRunJob).toHaveBeenCalledWith({
        runId: mockRun.id,
        projectId: mockRun.projectId,
        storyId: mockRun.storyId,
        agent: mockRun.agent,
      });
    });
  });
});
