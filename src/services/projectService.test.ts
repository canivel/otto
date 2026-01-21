/**
 * Tests for project service
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { generateSlug } from './projectService.js';

// Mock the database module
vi.mock('../db/index.js', () => ({
  getDb: vi.fn(() => ({
    select: vi.fn(() => ({
      from: vi.fn(() => ({
        where: vi.fn(() => ({
          limit: vi.fn(() => Promise.resolve([])),
          orderBy: vi.fn(() => ({
            limit: vi.fn(() => ({
              offset: vi.fn(() => Promise.resolve([])),
            })),
          })),
        })),
      })),
    })),
    insert: vi.fn(() => ({
      values: vi.fn(() => ({
        returning: vi.fn(() => Promise.resolve([{ id: 'new-uuid' }])),
      })),
    })),
    update: vi.fn(() => ({
      set: vi.fn(() => ({
        where: vi.fn(() => ({
          returning: vi.fn(() => Promise.resolve([{ id: 'updated-uuid' }])),
        })),
      })),
    })),
  })),
}));

describe('projectService', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe('generateSlug', () => {
    it('should convert name to lowercase', () => {
      expect(generateSlug('Test Project')).toBe('test-project');
    });

    it('should replace spaces with hyphens', () => {
      expect(generateSlug('my test project')).toBe('my-test-project');
    });

    it('should remove special characters', () => {
      expect(generateSlug('Test! @Project# $123')).toBe('test-project-123');
    });

    it('should replace underscores with hyphens', () => {
      expect(generateSlug('test_project_name')).toBe('test-project-name');
    });

    it('should collapse multiple hyphens', () => {
      expect(generateSlug('test---project')).toBe('test-project');
    });

    it('should trim leading and trailing hyphens', () => {
      expect(generateSlug(' -test project- ')).toBe('test-project');
    });

    it('should handle empty string', () => {
      expect(generateSlug('')).toBe('');
    });

    it('should handle string with only special characters', () => {
      expect(generateSlug('!@#$%')).toBe('');
    });

    it('should handle unicode characters', () => {
      // Unicode gets stripped, leaving just alphanumeric
      expect(generateSlug('café project')).toBe('caf-project');
    });

    it('should handle numbers at start', () => {
      expect(generateSlug('123 project')).toBe('123-project');
    });
  });
});
