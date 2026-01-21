/**
 * Tests for Story service
 */

/* eslint-disable @typescript-eslint/no-unsafe-argument */
/* eslint-disable @typescript-eslint/no-explicit-any */
/* eslint-disable @typescript-eslint/no-unsafe-assignment */
/* eslint-disable @typescript-eslint/no-unsafe-member-access */
/* eslint-disable @typescript-eslint/explicit-function-return-type */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { isValidStatus, updateStoryStatusByUuid } from './storyService.js';
import { getDb } from '../db/index.js';

// Mock database
vi.mock('../db/index.js', () => ({
  getDb: vi.fn(() => ({
    select: vi.fn(() => ({
      from: vi.fn(() => ({
        where: vi.fn(() => ({
          orderBy: vi.fn(() => ({
            limit: vi.fn(() => Promise.resolve([])),
          })),
          limit: vi.fn(() => Promise.resolve([])),
        })),
      })),
    })),
    insert: vi.fn(() => ({
      values: vi.fn(() => ({
        returning: vi.fn(() => Promise.resolve([])),
      })),
    })),
    update: vi.fn(() => ({
      set: vi.fn(() => ({
        where: vi.fn(() => ({
          returning: vi.fn(() => Promise.resolve([])),
        })),
      })),
    })),
  })),
}));

describe('storyService', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe('isValidStatus', () => {
    it('should accept "open" as valid status', () => {
      expect(isValidStatus('open')).toBe(true);
    });

    it('should accept "in_progress" as valid status', () => {
      expect(isValidStatus('in_progress')).toBe(true);
    });

    it('should accept "done" as valid status', () => {
      expect(isValidStatus('done')).toBe(true);
    });

    it('should accept "blocked" as valid status', () => {
      expect(isValidStatus('blocked')).toBe(true);
    });

    it('should reject invalid string status', () => {
      expect(isValidStatus('pending')).toBe(false);
      expect(isValidStatus('complete')).toBe(false);
      expect(isValidStatus('started')).toBe(false);
      expect(isValidStatus('waiting')).toBe(false);
      expect(isValidStatus('finished')).toBe(false);
      expect(isValidStatus('')).toBe(false);
    });

    it('should reject non-string values', () => {
      expect(isValidStatus(null)).toBe(false);
      expect(isValidStatus(undefined)).toBe(false);
      expect(isValidStatus(123)).toBe(false);
      expect(isValidStatus({})).toBe(false);
      expect(isValidStatus([])).toBe(false);
      expect(isValidStatus(true)).toBe(false);
    });

    it('should reject case-sensitive mismatches', () => {
      expect(isValidStatus('Open')).toBe(false);
      expect(isValidStatus('DONE')).toBe(false);
      expect(isValidStatus('In_Progress')).toBe(false);
      expect(isValidStatus('BLOCKED')).toBe(false);
    });
  });

  describe('updateStoryStatusByUuid', () => {
    it('should return null when story not found', async () => {
      const mockDb = {
        select: vi.fn(() => ({
          from: vi.fn(() => ({
            where: vi.fn(() => ({
              limit: vi.fn(() => Promise.resolve([])),
            })),
          })),
        })),
      };
      vi.mocked(getDb).mockReturnValue(mockDb as any);

      const result = await updateStoryStatusByUuid('non-existent-uuid', 'done');
      expect(result).toBeNull();
    });

    it('should update story status and set completedAt when status is done', async () => {
      const existingStory = {
        id: 'story-uuid',
        storyId: 'US-001',
        status: 'in_progress',
        title: 'Test Story',
      };

      const updatedStory = {
        ...existingStory,
        status: 'done',
        completedAt: expect.any(Date),
      };

      const mockSelect = vi.fn(() => ({
        from: vi.fn(() => ({
          where: vi.fn(() => ({
            limit: vi.fn(() => Promise.resolve([existingStory])),
          })),
        })),
      }));

      const mockReturning = vi.fn(() => Promise.resolve([updatedStory]));
      const mockWhere = vi.fn(() => ({ returning: mockReturning }));
      const mockSet = vi.fn(() => ({ where: mockWhere }));
      const mockUpdate = vi.fn(() => ({ set: mockSet }));

      const mockDb = {
        select: mockSelect,
        update: mockUpdate,
      };
      vi.mocked(getDb).mockReturnValue(mockDb as any);

      const result = await updateStoryStatusByUuid('story-uuid', 'done');

      expect(mockUpdate).toHaveBeenCalled();
      expect(mockSet).toHaveBeenCalledWith(
        expect.objectContaining({
          status: 'done',
          completedAt: expect.any(Date),
        })
      );
      expect(result).toEqual(updatedStory);
    });

    it('should clear completedAt when status changes from done to another status', async () => {
      const existingStory = {
        id: 'story-uuid',
        storyId: 'US-001',
        status: 'done',
        title: 'Test Story',
        completedAt: new Date(),
      };

      const updatedStory = {
        ...existingStory,
        status: 'in_progress',
        completedAt: null,
      };

      const mockSelect = vi.fn(() => ({
        from: vi.fn(() => ({
          where: vi.fn(() => ({
            limit: vi.fn(() => Promise.resolve([existingStory])),
          })),
        })),
      }));

      const mockReturning = vi.fn(() => Promise.resolve([updatedStory]));
      const mockWhere = vi.fn(() => ({ returning: mockReturning }));
      const mockSet = vi.fn(() => ({ where: mockWhere }));
      const mockUpdate = vi.fn(() => ({ set: mockSet }));

      const mockDb = {
        select: mockSelect,
        update: mockUpdate,
      };
      vi.mocked(getDb).mockReturnValue(mockDb as any);

      const result = await updateStoryStatusByUuid('story-uuid', 'in_progress');

      expect(mockSet).toHaveBeenCalledWith(
        expect.objectContaining({
          status: 'in_progress',
          completedAt: null,
        })
      );
      expect(result).toEqual(updatedStory);
    });
  });
});
