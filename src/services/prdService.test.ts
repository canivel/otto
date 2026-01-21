/**
 * Tests for PRD service
 */

/* eslint-disable @typescript-eslint/no-unsafe-argument */
/* eslint-disable @typescript-eslint/no-explicit-any */
/* eslint-disable @typescript-eslint/no-unsafe-assignment */
/* eslint-disable @typescript-eslint/no-unsafe-member-access */
/* eslint-disable @typescript-eslint/explicit-function-return-type */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  validatePrdContent,
  type PrdContent,
} from './prdService.js';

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
        onConflictDoUpdate: vi.fn(() => ({
          returning: vi.fn(() => Promise.resolve([])),
        })),
      })),
    })),
  })),
}));

describe('prdService', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe('validatePrdContent', () => {
    it('should reject null content', () => {
      const result = validatePrdContent(null);
      expect(result.valid).toBe(false);
      expect(result.errors).toHaveLength(1);
      expect(result.errors[0]?.field).toBe('root');
    });

    it('should reject undefined content', () => {
      const result = validatePrdContent(undefined);
      expect(result.valid).toBe(false);
    });

    it('should reject non-object content', () => {
      const result = validatePrdContent('string');
      expect(result.valid).toBe(false);
    });

    it('should reject array content', () => {
      const result = validatePrdContent([]);
      expect(result.valid).toBe(false);
    });

    it('should require version to be a number', () => {
      const result = validatePrdContent({
        version: '1',
        project: 'Test',
        stories: [],
      });
      expect(result.valid).toBe(false);
      expect(result.errors.some((e) => e.field === 'version')).toBe(true);
    });

    it('should require project to be a non-empty string', () => {
      const result = validatePrdContent({
        version: 1,
        project: '',
        stories: [],
      });
      expect(result.valid).toBe(false);
      expect(result.errors.some((e) => e.field === 'project')).toBe(true);
    });

    it('should require project to be a string', () => {
      const result = validatePrdContent({
        version: 1,
        project: 123,
        stories: [],
      });
      expect(result.valid).toBe(false);
      expect(result.errors.some((e) => e.field === 'project')).toBe(true);
    });

    it('should require stories to be an array', () => {
      const result = validatePrdContent({
        version: 1,
        project: 'Test',
        stories: 'not an array',
      });
      expect(result.valid).toBe(false);
      expect(result.errors.some((e) => e.field === 'stories')).toBe(true);
    });

    it('should validate each story is an object', () => {
      const result = validatePrdContent({
        version: 1,
        project: 'Test',
        stories: ['not an object'],
      });
      expect(result.valid).toBe(false);
      expect(result.errors.some((e) => e.field === 'stories[0]')).toBe(true);
    });

    it('should validate story id is required', () => {
      const result = validatePrdContent({
        version: 1,
        project: 'Test',
        stories: [{ title: 'Story' }],
      });
      expect(result.valid).toBe(false);
      expect(result.errors.some((e) => e.field === 'stories[0].id')).toBe(true);
    });

    it('should validate story title is required', () => {
      const result = validatePrdContent({
        version: 1,
        project: 'Test',
        stories: [{ id: 'US-001' }],
      });
      expect(result.valid).toBe(false);
      expect(result.errors.some((e) => e.field === 'stories[0].title')).toBe(true);
    });

    it('should validate story status values', () => {
      const invalidStatuses = ['pending', 'complete', 'started', 'waiting'];
      for (const status of invalidStatuses) {
        const result = validatePrdContent({
          version: 1,
          project: 'Test',
          stories: [{ id: 'US-001', title: 'Story', status }],
        });
        expect(result.valid).toBe(false);
        expect(result.errors.some((e) => e.field === 'stories[0].status')).toBe(true);
      }
    });

    it('should accept all valid status values', () => {
      const validStatuses = ['open', 'in_progress', 'done', 'blocked'];
      for (const status of validStatuses) {
        const result = validatePrdContent({
          version: 1,
          project: 'Test',
          stories: [{ id: 'US-001', title: 'Story', status }],
        });
        expect(result.valid).toBe(true);
      }
    });

    it('should allow story without status (defaults to open)', () => {
      const result = validatePrdContent({
        version: 1,
        project: 'Test',
        stories: [{ id: 'US-001', title: 'Story' }],
      });
      expect(result.valid).toBe(true);
    });

    it('should validate dependsOn is an array if provided', () => {
      const result = validatePrdContent({
        version: 1,
        project: 'Test',
        stories: [{ id: 'US-001', title: 'Story', dependsOn: 'US-000' }],
      });
      expect(result.valid).toBe(false);
      expect(result.errors.some((e) => e.field === 'stories[0].dependsOn')).toBe(true);
    });

    it('should accept dependsOn as array', () => {
      const result = validatePrdContent({
        version: 1,
        project: 'Test',
        stories: [{ id: 'US-001', title: 'Story', dependsOn: ['US-000'] }],
      });
      expect(result.valid).toBe(true);
    });

    it('should validate acceptanceCriteria is an array if provided', () => {
      const result = validatePrdContent({
        version: 1,
        project: 'Test',
        stories: [{ id: 'US-001', title: 'Story', acceptanceCriteria: 'not array' }],
      });
      expect(result.valid).toBe(false);
      expect(result.errors.some((e) => e.field === 'stories[0].acceptanceCriteria')).toBe(true);
    });

    it('should accept acceptanceCriteria as array', () => {
      const result = validatePrdContent({
        version: 1,
        project: 'Test',
        stories: [{ id: 'US-001', title: 'Story', acceptanceCriteria: ['AC 1', 'AC 2'] }],
      });
      expect(result.valid).toBe(true);
    });

    it('should validate overview is a string if provided', () => {
      const result = validatePrdContent({
        version: 1,
        project: 'Test',
        overview: 123,
        stories: [],
      });
      expect(result.valid).toBe(false);
      expect(result.errors.some((e) => e.field === 'overview')).toBe(true);
    });

    it('should validate goals is an array if provided', () => {
      const result = validatePrdContent({
        version: 1,
        project: 'Test',
        goals: 'not array',
        stories: [],
      });
      expect(result.valid).toBe(false);
      expect(result.errors.some((e) => e.field === 'goals')).toBe(true);
    });

    it('should validate nonGoals is an array if provided', () => {
      const result = validatePrdContent({
        version: 1,
        project: 'Test',
        nonGoals: {},
        stories: [],
      });
      expect(result.valid).toBe(false);
      expect(result.errors.some((e) => e.field === 'nonGoals')).toBe(true);
    });

    it('should validate qualityGates is an array if provided', () => {
      const result = validatePrdContent({
        version: 1,
        project: 'Test',
        qualityGates: 'npm test',
        stories: [],
      });
      expect(result.valid).toBe(false);
      expect(result.errors.some((e) => e.field === 'qualityGates')).toBe(true);
    });

    it('should accept complete valid PRD content', () => {
      const validContent: PrdContent = {
        version: 1,
        project: 'Otto Cloud',
        overview: 'A SaaS platform for autonomous coding agents',
        goals: ['Enable teams to run agents in the cloud'],
        nonGoals: ['Mobile native apps'],
        successMetrics: ['95%+ success rate'],
        openQuestions: ['Which cloud provider?'],
        stack: {
          framework: 'Node.js + Express',
          frontend: 'React 19 + Vite',
        },
        routes: [
          { path: '/', name: 'Landing', purpose: 'Marketing' },
        ],
        uiNotes: ['Dark mode support'],
        dataModel: [
          { entity: 'User', fields: ['id', 'email', 'name'] },
        ],
        rules: ['All execution in isolated pods'],
        qualityGates: ['npm run test', 'npm run lint'],
        stories: [
          {
            id: 'US-001',
            title: 'Initialize project',
            status: 'done',
            dependsOn: [],
            description: 'Set up the project structure',
            acceptanceCriteria: ['npm run build succeeds'],
          },
          {
            id: 'US-002',
            title: 'Add authentication',
            status: 'in_progress',
            dependsOn: ['US-001'],
          },
        ],
      };

      const result = validatePrdContent(validContent);
      expect(result.valid).toBe(true);
      expect(result.errors).toHaveLength(0);
    });

    it('should collect multiple validation errors', () => {
      const result = validatePrdContent({
        version: 'one',
        project: '',
        stories: [
          { id: '', title: '' },
          { title: 'Missing ID' },
        ],
      });
      expect(result.valid).toBe(false);
      expect(result.errors.length).toBeGreaterThan(3);
    });

    it('should validate multiple stories independently', () => {
      const result = validatePrdContent({
        version: 1,
        project: 'Test',
        stories: [
          { id: 'US-001', title: 'Valid story' },
          { id: '', title: 'Invalid story' },
          { id: 'US-003', title: 'Another valid story' },
        ],
      });
      expect(result.valid).toBe(false);
      expect(result.errors).toHaveLength(1);
      expect(result.errors[0]?.field).toBe('stories[1].id');
    });
  });
});
