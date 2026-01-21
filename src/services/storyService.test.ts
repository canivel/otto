/**
 * Tests for Story service
 */

/* eslint-disable @typescript-eslint/no-unsafe-argument */
/* eslint-disable @typescript-eslint/no-explicit-any */
/* eslint-disable @typescript-eslint/no-unsafe-assignment */
/* eslint-disable @typescript-eslint/no-unsafe-member-access */
/* eslint-disable @typescript-eslint/explicit-function-return-type */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { isValidStatus } from './storyService.js';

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
});
