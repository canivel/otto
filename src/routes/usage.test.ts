/**
 * Tests for Usage routes
 */

/* eslint-disable @typescript-eslint/no-unsafe-argument */
/* eslint-disable @typescript-eslint/no-explicit-any */
/* eslint-disable @typescript-eslint/no-unsafe-assignment */
/* eslint-disable @typescript-eslint/no-unsafe-member-access */
/* eslint-disable @typescript-eslint/unbound-method */
/* eslint-disable @typescript-eslint/explicit-function-return-type */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import express from 'express';
import { usageRouter } from './usage.js';

// Mock @clerk/express
vi.mock('@clerk/express', () => ({
  clerkMiddleware: vi.fn(
    () =>
      (_req: unknown, _res: unknown, next: () => void): void =>
        next()
  ),
  getAuth: vi.fn(),
}));

// Mock user service
vi.mock('../services/userService.js', () => ({
  getUserByClerkId: vi.fn(),
}));

// Mock organization service
vi.mock('../services/organizationService.js', () => ({
  getMembership: vi.fn(),
}));

// Mock usage service
vi.mock('../services/usageService.js', () => ({
  listUsageRecords: vi.fn(),
}));

import { getAuth } from '@clerk/express';
import { getUserByClerkId } from '../services/userService.js';
import { getMembership } from '../services/organizationService.js';
import { listUsageRecords } from '../services/usageService.js';

describe('usage routes', () => {
  let app: express.Application;

  const mockAuthenticatedUser = (overrides = {}) => {
    vi.mocked(getAuth).mockReturnValue({
      userId: 'user_123',
      sessionId: 'sess_123',
      sessionClaims: null,
      actor: null,
      orgId: 'org_clerk_123',
      orgRole: 'org:member',
      orgSlug: 'test-org',
      orgPermissions: null,
      factorVerificationAge: null,
      sessionStatus: 'active',
      tokenType: 'session',
      isAuthenticated: true,
      getToken: vi.fn(),
      has: vi.fn(),
      debug: vi.fn(),
      ...overrides,
    } as any);
  };

  const mockUnauthenticated = () => {
    vi.mocked(getAuth).mockReturnValue({
      userId: null,
      sessionId: null,
      sessionClaims: null,
      actor: null,
      orgId: null,
      orgRole: null,
      orgSlug: null,
      orgPermissions: null,
      factorVerificationAge: null,
      sessionStatus: null,
      tokenType: null,
      isAuthenticated: false,
      getToken: vi.fn(),
      has: vi.fn(),
      debug: vi.fn(),
    } as any);
  };

  const mockUser = {
    id: 'user-uuid',
    email: 'test@example.com',
    name: 'Test User',
    clerkUserId: 'user_123',
    avatarUrl: null,
    createdAt: new Date(),
    updatedAt: new Date(),
  };

  const mockMembership = {
    id: 'membership-uuid',
    orgId: 'org-uuid',
    userId: 'user-uuid',
    role: 'member' as const,
    createdAt: new Date(),
  };

  beforeEach(() => {
    vi.clearAllMocks();
    app = express();
    app.use(express.json());
    app.use('/api/orgs', usageRouter);
  });

  describe('GET /api/orgs/:orgId/usage', () => {
    it('should return 401 when not authenticated', async () => {
      mockUnauthenticated();

      const response = await request(app).get('/api/orgs/org-uuid/usage');

      expect(response.status).toBe(401);
    });

    it('should return 404 when user not found', async () => {
      mockAuthenticatedUser();
      vi.mocked(getUserByClerkId).mockResolvedValue(null);

      const response = await request(app).get('/api/orgs/org-uuid/usage');

      expect(response.status).toBe(404);
      expect(response.body).toHaveProperty('error', 'UserNotFound');
    });

    it('should return 403 when user not member of org', async () => {
      mockAuthenticatedUser();
      vi.mocked(getUserByClerkId).mockResolvedValue(mockUser);
      vi.mocked(getMembership).mockResolvedValue(null);

      const response = await request(app).get('/api/orgs/org-uuid/usage');

      expect(response.status).toBe(403);
      expect(response.body).toHaveProperty('error', 'Forbidden');
    });

    it('should return usage records with aggregation', async () => {
      mockAuthenticatedUser();
      vi.mocked(getUserByClerkId).mockResolvedValue(mockUser);
      vi.mocked(getMembership).mockResolvedValue(mockMembership);

      const mockUsageResponse = {
        records: [
          {
            id: 'usage-1',
            runId: 'run-1',
            tokensUsed: 1000,
            cost: '0.0066',
            recordedAt: new Date('2026-01-15T10:00:00Z'),
          },
          {
            id: 'usage-2',
            runId: 'run-2',
            tokensUsed: 2000,
            cost: '0.0132',
            recordedAt: new Date('2026-01-14T10:00:00Z'),
          },
        ],
        total: 2,
        aggregation: {
          totalTokens: 3000,
          totalCost: 0.0198,
          recordCount: 2,
        },
      };

      vi.mocked(listUsageRecords).mockResolvedValue(mockUsageResponse);

      const response = await request(app).get('/api/orgs/org-uuid/usage');

      expect(response.status).toBe(200);
      expect(response.body.records).toHaveLength(2);
      expect(response.body.total).toBe(2);
      expect(response.body.aggregation.totalTokens).toBe(3000);
      expect(response.body.pagination).toEqual({
        limit: 50,
        offset: 0,
        hasMore: false,
      });
    });

    it('should support date filtering', async () => {
      mockAuthenticatedUser();
      vi.mocked(getUserByClerkId).mockResolvedValue(mockUser);
      vi.mocked(getMembership).mockResolvedValue(mockMembership);
      vi.mocked(listUsageRecords).mockResolvedValue({
        records: [],
        total: 0,
        aggregation: { totalTokens: 0, totalCost: 0, recordCount: 0 },
      });

      const response = await request(app)
        .get('/api/orgs/org-uuid/usage')
        .query({
          startDate: '2026-01-01T00:00:00Z',
          endDate: '2026-01-31T23:59:59Z',
        });

      expect(response.status).toBe(200);
      expect(listUsageRecords).toHaveBeenCalledWith(
        'org-uuid',
        expect.objectContaining({
          startDate: expect.any(Date),
          endDate: expect.any(Date),
        })
      );
    });

    it('should support pagination', async () => {
      mockAuthenticatedUser();
      vi.mocked(getUserByClerkId).mockResolvedValue(mockUser);
      vi.mocked(getMembership).mockResolvedValue(mockMembership);
      vi.mocked(listUsageRecords).mockResolvedValue({
        records: Array(10)
          .fill(null)
          .map((_, i) => ({
            id: `usage-${i}`,
            runId: `run-${i}`,
            tokensUsed: 1000,
            cost: '0.0066',
            recordedAt: new Date(),
          })),
        total: 25,
        aggregation: { totalTokens: 25000, totalCost: 0.165, recordCount: 25 },
      });

      const response = await request(app)
        .get('/api/orgs/org-uuid/usage')
        .query({ limit: '10', offset: '10' });

      expect(response.status).toBe(200);
      expect(listUsageRecords).toHaveBeenCalledWith(
        'org-uuid',
        expect.objectContaining({ limit: 10, offset: 10 })
      );
      expect(response.body.pagination).toEqual({
        limit: 10,
        offset: 10,
        hasMore: true,
      });
    });

    it('should enforce max limit of 100', async () => {
      mockAuthenticatedUser();
      vi.mocked(getUserByClerkId).mockResolvedValue(mockUser);
      vi.mocked(getMembership).mockResolvedValue(mockMembership);
      vi.mocked(listUsageRecords).mockResolvedValue({
        records: [],
        total: 0,
        aggregation: { totalTokens: 0, totalCost: 0, recordCount: 0 },
      });

      await request(app)
        .get('/api/orgs/org-uuid/usage')
        .query({ limit: '500' });

      expect(listUsageRecords).toHaveBeenCalledWith(
        'org-uuid',
        expect.objectContaining({ limit: 100 })
      );
    });

    it('should return 400 for invalid startDate', async () => {
      mockAuthenticatedUser();
      vi.mocked(getUserByClerkId).mockResolvedValue(mockUser);
      vi.mocked(getMembership).mockResolvedValue(mockMembership);

      const response = await request(app)
        .get('/api/orgs/org-uuid/usage')
        .query({ startDate: 'invalid-date' });

      expect(response.status).toBe(400);
      expect(response.body).toHaveProperty('error', 'InvalidStartDate');
    });

    it('should return 400 for invalid endDate', async () => {
      mockAuthenticatedUser();
      vi.mocked(getUserByClerkId).mockResolvedValue(mockUser);
      vi.mocked(getMembership).mockResolvedValue(mockMembership);

      const response = await request(app)
        .get('/api/orgs/org-uuid/usage')
        .query({ endDate: 'invalid-date' });

      expect(response.status).toBe(400);
      expect(response.body).toHaveProperty('error', 'InvalidEndDate');
    });

    it('should handle service errors', async () => {
      mockAuthenticatedUser();
      vi.mocked(getUserByClerkId).mockResolvedValue(mockUser);
      vi.mocked(getMembership).mockResolvedValue(mockMembership);
      vi.mocked(listUsageRecords).mockRejectedValue(new Error('Database error'));

      const response = await request(app).get('/api/orgs/org-uuid/usage');

      expect(response.status).toBe(500);
      expect(response.body).toHaveProperty('error', 'GetUsageFailed');
    });
  });
});
