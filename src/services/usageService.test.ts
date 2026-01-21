/**
 * Tests for Usage service
 */

/* eslint-disable @typescript-eslint/no-unsafe-argument */
/* eslint-disable @typescript-eslint/no-explicit-any */
/* eslint-disable @typescript-eslint/no-unsafe-assignment */
/* eslint-disable @typescript-eslint/no-unsafe-member-access */
/* eslint-disable @typescript-eslint/no-unsafe-call */
/* eslint-disable @typescript-eslint/unbound-method */
/* eslint-disable @typescript-eslint/explicit-function-return-type */

import { describe, it, expect, vi, beforeEach } from 'vitest';

// Mock the config
vi.mock('../config/index.js', () => ({
  config: {
    stripe: {
      secretKey: 'sk_test_mock',
      webhookSecret: 'whsec_mock',
    },
  },
}));

// Mock the database
vi.mock('../db/index.js', () => ({
  getDb: vi.fn(),
}));

// Mock Stripe service
vi.mock('./stripeService.js', () => ({
  createUsageRecord: vi.fn(),
  getStripeClient: vi.fn(() => ({})),
}));

import { getDb } from '../db/index.js';
import { createUsageRecord } from './stripeService.js';
import {
  calculateCost,
  recordUsage,
  reportUsageToStripe,
  recordAndReportUsage,
  getUsageAggregation,
  listUsageRecords,
  getUsageByRunId,
} from './usageService.js';

describe('usageService', () => {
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

    // Default mock implementations
    mockDbReturning = vi.fn().mockResolvedValue([]);
    mockDbValues = vi.fn().mockReturnValue({ returning: mockDbReturning });
    mockDbOffset = vi.fn().mockResolvedValue([]);
    mockDbLimit = vi.fn().mockResolvedValue([]);
    mockDbOrderBy = vi.fn().mockReturnValue({ limit: mockDbLimit, offset: mockDbOffset });
    mockDbWhere = vi.fn().mockImplementation(() => ({
      orderBy: mockDbOrderBy,
      limit: mockDbLimit,
    }));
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

  describe('calculateCost', () => {
    it('should calculate cost for Claude agent', () => {
      // 1000 tokens * 0.0066 per K = 0.0066
      const cost = calculateCost(1000, 'claude');
      expect(cost).toBeCloseTo(0.0066, 4);
    });

    it('should calculate cost for OpenAI agent', () => {
      // 1000 tokens * 0.008 per K = 0.008
      const cost = calculateCost(1000, 'openai');
      expect(cost).toBeCloseTo(0.008, 4);
    });

    it('should handle large token counts', () => {
      // 1,000,000 tokens * 0.0066 per K = 6.60
      const cost = calculateCost(1000000, 'claude');
      expect(cost).toBeCloseTo(6.6, 2);
    });

    it('should default to OpenAI pricing for unknown agent', () => {
      const cost = calculateCost(1000, 'unknown');
      expect(cost).toBeCloseTo(0.008, 4);
    });
  });

  describe('recordUsage', () => {
    it('should record usage for a run', async () => {
      // Setup mocks - run lookup returns project info
      mockDbWhere.mockReturnValueOnce({
        limit: vi.fn().mockResolvedValueOnce([
          { id: 'run-uuid', projectId: 'project-uuid' },
        ]),
      });
      // Project lookup
      mockDbWhere.mockReturnValueOnce({
        limit: vi.fn().mockResolvedValueOnce([{ orgId: 'org-uuid' }]),
      });

      // Insert usage record
      const mockUsageRecord = {
        id: 'usage-uuid',
        orgId: 'org-uuid',
        runId: 'run-uuid',
        tokensUsed: 5000,
        cost: '0.0330',
        recordedAt: new Date(),
      };
      mockDbReturning.mockResolvedValueOnce([mockUsageRecord]);

      const result = await recordUsage('run-uuid', 5000, 'claude');

      expect(result).toEqual(mockUsageRecord);
      expect(mockDbInsert).toHaveBeenCalled();
    });

    it('should throw if run not found', async () => {
      mockDbWhere.mockReturnValueOnce({
        limit: vi.fn().mockResolvedValueOnce([]),
      });

      await expect(recordUsage('unknown-run', 1000, 'claude')).rejects.toThrow(
        'Run not found: unknown-run'
      );
    });

    it('should throw if project not found', async () => {
      mockDbWhere.mockReturnValueOnce({
        limit: vi.fn().mockResolvedValueOnce([
          { id: 'run-uuid', projectId: 'project-uuid' },
        ]),
      });
      mockDbWhere.mockReturnValueOnce({
        limit: vi.fn().mockResolvedValueOnce([]),
      });

      await expect(recordUsage('run-uuid', 1000, 'claude')).rejects.toThrow(
        'Project not found for run: run-uuid'
      );
    });
  });

  describe('reportUsageToStripe', () => {
    it('should report usage to Stripe when customer exists', async () => {
      mockDbWhere.mockReturnValueOnce({
        limit: vi.fn().mockResolvedValueOnce([
          { stripeCustomerId: 'cus_mock123' },
        ]),
      });
      vi.mocked(createUsageRecord).mockResolvedValueOnce({} as any);

      const result = await reportUsageToStripe('org-uuid', 1000, 'run-uuid');

      expect(result).toBe(true);
      expect(createUsageRecord).toHaveBeenCalledWith({
        eventName: 'otto_tokens_used',
        stripeCustomerId: 'cus_mock123',
        value: 1000,
        identifier: 'run-uuid',
      });
    });

    it('should return false when org has no Stripe customer', async () => {
      mockDbWhere.mockReturnValueOnce({
        limit: vi.fn().mockResolvedValueOnce([
          { stripeCustomerId: null },
        ]),
      });

      const result = await reportUsageToStripe('org-uuid', 1000);

      expect(result).toBe(false);
      expect(createUsageRecord).not.toHaveBeenCalled();
    });

    it('should return false on Stripe API error (non-blocking)', async () => {
      mockDbWhere.mockReturnValueOnce({
        limit: vi.fn().mockResolvedValueOnce([
          { stripeCustomerId: 'cus_mock123' },
        ]),
      });
      vi.mocked(createUsageRecord).mockRejectedValueOnce(new Error('Stripe error'));

      const result = await reportUsageToStripe('org-uuid', 1000);

      expect(result).toBe(false);
    });
  });

  describe('recordAndReportUsage', () => {
    it('should record locally and report to Stripe', async () => {
      // Run lookup
      mockDbWhere.mockReturnValueOnce({
        limit: vi.fn().mockResolvedValueOnce([
          { id: 'run-uuid', projectId: 'project-uuid' },
        ]),
      });
      // Project lookup
      mockDbWhere.mockReturnValueOnce({
        limit: vi.fn().mockResolvedValueOnce([{ orgId: 'org-uuid' }]),
      });

      // Insert
      const mockUsageRecord = {
        id: 'usage-uuid',
        orgId: 'org-uuid',
        runId: 'run-uuid',
        tokensUsed: 2000,
        cost: '0.0132',
        recordedAt: new Date(),
      };
      mockDbReturning.mockResolvedValueOnce([mockUsageRecord]);

      // Stripe org lookup
      mockDbWhere.mockReturnValueOnce({
        limit: vi.fn().mockResolvedValueOnce([{ stripeCustomerId: 'cus_mock' }]),
      });
      vi.mocked(createUsageRecord).mockResolvedValueOnce({} as any);

      const result = await recordAndReportUsage('run-uuid', 2000, 'claude');

      expect(result).toEqual(mockUsageRecord);
      expect(createUsageRecord).toHaveBeenCalled();
    });
  });

  describe('getUsageAggregation', () => {
    it('should return aggregated usage for org', async () => {
      mockDbWhere.mockResolvedValueOnce([
        { totalTokens: 10000, totalCost: 0.066, recordCount: 5 },
      ]);

      const startDate = new Date('2026-01-01');
      const endDate = new Date('2026-01-31');

      const result = await getUsageAggregation('org-uuid', startDate, endDate);

      expect(result).toEqual({
        totalTokens: 10000,
        totalCost: 0.066,
        recordCount: 5,
      });
    });

    it('should return zeros when no usage', async () => {
      mockDbWhere.mockResolvedValueOnce([
        { totalTokens: 0, totalCost: 0, recordCount: 0 },
      ]);

      const startDate = new Date('2026-01-01');
      const endDate = new Date('2026-01-31');

      const result = await getUsageAggregation('org-uuid', startDate, endDate);

      expect(result).toEqual({
        totalTokens: 0,
        totalCost: 0,
        recordCount: 0,
      });
    });
  });

  describe('listUsageRecords', () => {
    it('should return paginated usage records', async () => {
      const mockRecords = [
        {
          id: 'usage-1',
          runId: 'run-1',
          tokensUsed: 1000,
          cost: '0.0066',
          recordedAt: new Date('2026-01-15'),
        },
        {
          id: 'usage-2',
          runId: 'run-2',
          tokensUsed: 2000,
          cost: '0.0132',
          recordedAt: new Date('2026-01-14'),
        },
      ];

      // First select: Records query with where -> orderBy -> limit -> offset chain
      mockDbWhere.mockImplementationOnce(() => ({
        orderBy: vi.fn().mockReturnValue({
          limit: vi.fn().mockReturnValue({
            offset: vi.fn().mockResolvedValueOnce(mockRecords),
          }),
        }),
      }));

      // Second select: Count query - where returns the result directly (no chain)
      mockDbWhere.mockResolvedValueOnce([{ count: 2 }]);

      // Third select: Aggregation query
      mockDbWhere.mockResolvedValueOnce([
        { totalTokens: 3000, totalCost: 0.0198, recordCount: 2 },
      ]);

      const result = await listUsageRecords('org-uuid', {
        limit: 10,
        offset: 0,
      });

      expect(result.records).toHaveLength(2);
      expect(result.total).toBe(2);
      expect(result.aggregation.totalTokens).toBe(3000);
    });

    it('should support date filtering', async () => {
      // First select: Records query
      mockDbWhere.mockImplementationOnce(() => ({
        orderBy: vi.fn().mockReturnValue({
          limit: vi.fn().mockReturnValue({
            offset: vi.fn().mockResolvedValueOnce([]),
          }),
        }),
      }));

      // Count query
      mockDbWhere.mockResolvedValueOnce([{ count: 0 }]);

      // Aggregation query
      mockDbWhere.mockResolvedValueOnce([
        { totalTokens: 0, totalCost: 0, recordCount: 0 },
      ]);

      const startDate = new Date('2026-01-01');
      const endDate = new Date('2026-01-31');

      const result = await listUsageRecords('org-uuid', {
        startDate,
        endDate,
      });

      expect(result.records).toHaveLength(0);
      expect(result.total).toBe(0);
    });
  });

  describe('getUsageByRunId', () => {
    it('should return usage record for run', async () => {
      const mockUsage = {
        id: 'usage-uuid',
        orgId: 'org-uuid',
        runId: 'run-uuid',
        tokensUsed: 1000,
        cost: '0.0066',
        recordedAt: new Date(),
      };
      mockDbWhere.mockReturnValueOnce({
        limit: vi.fn().mockResolvedValueOnce([mockUsage]),
      });

      const result = await getUsageByRunId('run-uuid');

      expect(result).toEqual(mockUsage);
    });

    it('should return null when no usage found', async () => {
      mockDbWhere.mockReturnValueOnce({
        limit: vi.fn().mockResolvedValueOnce([]),
      });

      const result = await getUsageByRunId('unknown-run');

      expect(result).toBeNull();
    });
  });
});
