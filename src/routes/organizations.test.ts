/**
 * Tests for organization routes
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
import { organizationsRouter } from './organizations.js';

// Mock @clerk/express
vi.mock('@clerk/express', () => ({
  clerkMiddleware: vi.fn(
    () =>
      (_req: unknown, _res: unknown, next: () => void): void =>
        next()
  ),
  clerkClient: {
    organizations: {
      getOrganization: vi.fn(),
    },
  },
  getAuth: vi.fn(),
}));

// Mock user service
vi.mock('../services/userService.js', () => ({
  getUserByClerkId: vi.fn(),
}));

// Mock organization service
vi.mock('../services/organizationService.js', () => ({
  syncOrgFromClerk: vi.fn(),
  syncMembershipFromClerk: vi.fn(),
  getOrgsForUser: vi.fn(),
  getOrgById: vi.fn(),
  getMembership: vi.fn(),
}));

import { getAuth, clerkClient } from '@clerk/express';
import { getUserByClerkId } from '../services/userService.js';
import {
  syncOrgFromClerk,
  syncMembershipFromClerk,
  getOrgsForUser,
  getOrgById,
  getMembership,
} from '../services/organizationService.js';

describe('organizations routes', () => {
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

  beforeEach(() => {
    vi.clearAllMocks();
    app = express();
    app.use(express.json());
    app.use('/api/orgs', organizationsRouter);
  });

  describe('POST /api/orgs/sync', () => {
    it('should return 401 when not authenticated', async () => {
      mockUnauthenticated();

      const response = await request(app).post('/api/orgs/sync');

      expect(response.status).toBe(401);
      expect(response.body).toHaveProperty('error', 'Unauthorized');
    });

    it('should return 400 when no organization is selected', async () => {
      mockAuthenticatedUser({ orgId: null });

      const response = await request(app).post('/api/orgs/sync');

      expect(response.status).toBe(400);
      expect(response.body).toHaveProperty('error', 'NoOrganization');
    });

    it('should sync organization and membership successfully', async () => {
      mockAuthenticatedUser();

      const mockClerkOrg = {
        id: 'org_clerk_123',
        name: 'Test Org',
        slug: 'test-org',
      };

      const mockOrg = {
        id: 'uuid-1',
        name: 'Test Org',
        slug: 'test-org',
        plan: 'free',
        createdAt: new Date(),
        updatedAt: new Date(),
      };

      const mockMembership = {
        id: 'membership-uuid',
        role: 'member',
        createdAt: new Date(),
      };

      vi.mocked(clerkClient.organizations.getOrganization).mockResolvedValue(
        mockClerkOrg as any
      );
      vi.mocked(syncOrgFromClerk).mockResolvedValue({
        organization: mockOrg as any,
        created: true,
      });
      vi.mocked(syncMembershipFromClerk).mockResolvedValue({
        membership: mockMembership as any,
        created: true,
      });

      const response = await request(app).post('/api/orgs/sync');

      expect(response.status).toBe(201);
      expect(response.body).toHaveProperty('organization');
      expect(response.body.organization.name).toBe('Test Org');
      expect(response.body).toHaveProperty('membership');
      expect(response.body.created.organization).toBe(true);
      expect(response.body.created.membership).toBe(true);
    });

    it('should return 200 when updating existing organization', async () => {
      mockAuthenticatedUser();

      const mockClerkOrg = {
        id: 'org_clerk_123',
        name: 'Updated Org',
        slug: 'updated-org',
      };

      const mockOrg = {
        id: 'uuid-1',
        name: 'Updated Org',
        slug: 'updated-org',
        plan: 'free',
        createdAt: new Date(),
        updatedAt: new Date(),
      };

      const mockMembership = {
        id: 'membership-uuid',
        role: 'member',
        createdAt: new Date(),
      };

      vi.mocked(clerkClient.organizations.getOrganization).mockResolvedValue(
        mockClerkOrg as any
      );
      vi.mocked(syncOrgFromClerk).mockResolvedValue({
        organization: mockOrg as any,
        created: false,
      });
      vi.mocked(syncMembershipFromClerk).mockResolvedValue({
        membership: mockMembership as any,
        created: false,
      });

      const response = await request(app).post('/api/orgs/sync');

      expect(response.status).toBe(200);
      expect(response.body.created.organization).toBe(false);
      expect(response.body.created.membership).toBe(false);
    });

    it('should handle Clerk API errors', async () => {
      mockAuthenticatedUser();

      vi.mocked(clerkClient.organizations.getOrganization).mockRejectedValue(
        new Error('Clerk API error')
      );

      const response = await request(app).post('/api/orgs/sync');

      expect(response.status).toBe(500);
      expect(response.body).toHaveProperty('error', 'SyncFailed');
    });
  });

  describe('GET /api/orgs', () => {
    it('should return 401 when not authenticated', async () => {
      mockUnauthenticated();

      const response = await request(app).get('/api/orgs');

      expect(response.status).toBe(401);
    });

    it('should return 404 when user not found', async () => {
      mockAuthenticatedUser();
      vi.mocked(getUserByClerkId).mockResolvedValue(null);

      const response = await request(app).get('/api/orgs');

      expect(response.status).toBe(404);
      expect(response.body).toHaveProperty('error', 'UserNotFound');
    });

    it('should list user organizations', async () => {
      mockAuthenticatedUser();

      const mockUser = {
        id: 'user-uuid',
        email: 'test@example.com',
        name: 'Test User',
        clerkUserId: 'user_123',
        avatarUrl: null,
        createdAt: new Date(),
        updatedAt: new Date(),
      };

      const mockOrgs = [
        {
          id: 'org-1',
          name: 'Org 1',
          slug: 'org-1',
          plan: 'free',
          createdAt: new Date(),
          updatedAt: new Date(),
        },
        {
          id: 'org-2',
          name: 'Org 2',
          slug: 'org-2',
          plan: 'pro',
          createdAt: new Date(),
          updatedAt: new Date(),
        },
      ];

      vi.mocked(getUserByClerkId).mockResolvedValue(mockUser);
      vi.mocked(getOrgsForUser).mockResolvedValue(mockOrgs as any);

      const response = await request(app).get('/api/orgs');

      expect(response.status).toBe(200);
      expect(response.body).toHaveProperty('organizations');
      expect(response.body.organizations).toHaveLength(2);
      expect(response.body.organizations[0].name).toBe('Org 1');
    });

    it('should return empty array when user has no organizations', async () => {
      mockAuthenticatedUser();

      const mockUser = {
        id: 'user-uuid',
        email: 'test@example.com',
        name: 'Test User',
        clerkUserId: 'user_123',
        avatarUrl: null,
        createdAt: new Date(),
        updatedAt: new Date(),
      };

      vi.mocked(getUserByClerkId).mockResolvedValue(mockUser);
      vi.mocked(getOrgsForUser).mockResolvedValue([]);

      const response = await request(app).get('/api/orgs');

      expect(response.status).toBe(200);
      expect(response.body.organizations).toHaveLength(0);
    });
  });

  describe('GET /api/orgs/:orgId', () => {
    it('should return 401 when not authenticated', async () => {
      mockUnauthenticated();

      const response = await request(app).get('/api/orgs/some-org-id');

      expect(response.status).toBe(401);
    });

    it('should return 404 when user not found', async () => {
      mockAuthenticatedUser();
      vi.mocked(getUserByClerkId).mockResolvedValue(null);

      const response = await request(app).get('/api/orgs/some-org-id');

      expect(response.status).toBe(404);
      expect(response.body).toHaveProperty('error', 'UserNotFound');
    });

    it('should return 404 when organization not found', async () => {
      mockAuthenticatedUser();

      const mockUser = {
        id: 'user-uuid',
        email: 'test@example.com',
        name: 'Test User',
        clerkUserId: 'user_123',
        avatarUrl: null,
        createdAt: new Date(),
        updatedAt: new Date(),
      };

      vi.mocked(getUserByClerkId).mockResolvedValue(mockUser);
      vi.mocked(getOrgById).mockResolvedValue(null);

      const response = await request(app).get('/api/orgs/non-existent-org');

      expect(response.status).toBe(404);
      expect(response.body).toHaveProperty('error', 'OrgNotFound');
    });

    it('should return 403 when user is not a member', async () => {
      mockAuthenticatedUser();

      const mockUser = {
        id: 'user-uuid',
        email: 'test@example.com',
        name: 'Test User',
        clerkUserId: 'user_123',
        avatarUrl: null,
        createdAt: new Date(),
        updatedAt: new Date(),
      };

      const mockOrg = {
        id: 'org-uuid',
        name: 'Test Org',
        slug: 'test-org',
        clerkOrgId: 'org_clerk',
        stripeCustomerId: null,
        plan: 'free' as const,
        createdAt: new Date(),
        updatedAt: new Date(),
      };

      vi.mocked(getUserByClerkId).mockResolvedValue(mockUser);
      vi.mocked(getOrgById).mockResolvedValue(mockOrg);
      vi.mocked(getMembership).mockResolvedValue(null);

      const response = await request(app).get('/api/orgs/org-uuid');

      expect(response.status).toBe(403);
      expect(response.body).toHaveProperty('error', 'Forbidden');
      expect(response.body).toHaveProperty(
        'message',
        'You are not a member of this organization'
      );
    });

    it('should return organization when user is a member', async () => {
      mockAuthenticatedUser();

      const mockUser = {
        id: 'user-uuid',
        email: 'test@example.com',
        name: 'Test User',
        clerkUserId: 'user_123',
        avatarUrl: null,
        createdAt: new Date(),
        updatedAt: new Date(),
      };

      const mockOrg = {
        id: 'org-uuid',
        name: 'Test Org',
        slug: 'test-org',
        clerkOrgId: 'org_clerk',
        stripeCustomerId: null,
        plan: 'pro' as const,
        createdAt: new Date(),
        updatedAt: new Date(),
      };

      const mockMembership = {
        id: 'membership-uuid',
        orgId: 'org-uuid',
        userId: 'user-uuid',
        role: 'admin' as const,
        createdAt: new Date(),
      };

      vi.mocked(getUserByClerkId).mockResolvedValue(mockUser);
      vi.mocked(getOrgById).mockResolvedValue(mockOrg);
      vi.mocked(getMembership).mockResolvedValue(mockMembership);

      const response = await request(app).get('/api/orgs/org-uuid');

      expect(response.status).toBe(200);
      expect(response.body).toHaveProperty('organization');
      expect(response.body.organization.name).toBe('Test Org');
      expect(response.body.organization.plan).toBe('pro');
      expect(response.body).toHaveProperty('membership');
      expect(response.body.membership.role).toBe('admin');
    });
  });
});
