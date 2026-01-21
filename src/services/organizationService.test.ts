/**
 * Tests for organization service
 */

/* eslint-disable @typescript-eslint/explicit-function-return-type */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  syncOrgFromClerk,
  syncMembershipFromClerk,
  getOrgByClerkId,
  getOrgById,
  getOrgsForUser,
  getMembership,
  type ClerkOrgData,
  type ClerkMembershipData,
} from './organizationService.js';

// Store mock results for each test
let mockSelectResults: unknown[][] = [];
let mockInsertResult: unknown[] = [];
let mockUpdateResult: unknown[] = [];
let selectCallIndex = 0;

// Mock the database with factory function
vi.mock('../db/index.js', () => ({
  getDb: () => ({
    select: () => ({
      from: () => ({
        where: () => ({
          limit: () => {
            const result = mockSelectResults[selectCallIndex] ?? [];
            selectCallIndex++;
            return Promise.resolve(result);
          },
        }),
        innerJoin: () => ({
          where: () => {
            const result = mockSelectResults[selectCallIndex] ?? [];
            selectCallIndex++;
            return Promise.resolve(result);
          },
        }),
      }),
    }),
    insert: () => ({
      values: () => ({
        returning: () => Promise.resolve(mockInsertResult),
      }),
    }),
    update: () => ({
      set: () => ({
        where: () => ({
          returning: () => Promise.resolve(mockUpdateResult),
        }),
      }),
    }),
  }),
}));

describe('organizationService', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockSelectResults = [];
    mockInsertResult = [];
    mockUpdateResult = [];
    selectCallIndex = 0;
  });

  describe('syncOrgFromClerk', () => {
    const mockClerkOrgData: ClerkOrgData = {
      clerkOrgId: 'org_123',
      name: 'Test Organization',
      slug: 'test-org',
    };

    it('should create a new organization when it does not exist', async () => {
      const newOrg = {
        id: 'uuid-1',
        clerkOrgId: mockClerkOrgData.clerkOrgId,
        name: mockClerkOrgData.name,
        slug: mockClerkOrgData.slug,
        stripeCustomerId: null,
        plan: 'free',
        createdAt: new Date(),
        updatedAt: new Date(),
      };

      // No existing org found
      mockSelectResults = [[]];
      // Insert returns new org
      mockInsertResult = [newOrg];

      const result = await syncOrgFromClerk(mockClerkOrgData);

      expect(result.created).toBe(true);
      expect(result.organization.id).toBe('uuid-1');
      expect(result.organization.name).toBe('Test Organization');
    });

    it('should update an existing organization when it exists', async () => {
      const existingOrg = {
        id: 'uuid-1',
        clerkOrgId: 'org_123',
        name: 'Old Name',
        slug: 'old-slug',
        stripeCustomerId: null,
        plan: 'free',
        createdAt: new Date(),
        updatedAt: new Date(),
      };

      const updatedOrg = {
        ...existingOrg,
        name: 'Test Organization',
        slug: 'test-org',
        updatedAt: new Date(),
      };

      // Existing org found
      mockSelectResults = [[existingOrg]];
      // Update returns updated org
      mockUpdateResult = [updatedOrg];

      const result = await syncOrgFromClerk(mockClerkOrgData);

      expect(result.created).toBe(false);
      expect(result.organization.name).toBe('Test Organization');
    });

    it('should throw error if insert fails', async () => {
      mockSelectResults = [[]];
      mockInsertResult = [];

      await expect(syncOrgFromClerk(mockClerkOrgData)).rejects.toThrow(
        'Failed to create organization'
      );
    });
  });

  describe('syncMembershipFromClerk', () => {
    const mockMembershipData: ClerkMembershipData = {
      clerkOrgId: 'org_123',
      clerkUserId: 'user_123',
      role: 'member',
    };

    it('should throw error if organization not found', async () => {
      mockSelectResults = [[]];

      await expect(syncMembershipFromClerk(mockMembershipData)).rejects.toThrow(
        'Organization not found for Clerk org ID: org_123'
      );
    });

    it('should throw error if user not found', async () => {
      const existingOrg = {
        id: 'org-uuid',
        clerkOrgId: 'org_123',
        name: 'Test Org',
        slug: 'test-org',
        stripeCustomerId: null,
        plan: 'free',
        createdAt: new Date(),
        updatedAt: new Date(),
      };

      // First call: org found, second call: user not found
      mockSelectResults = [[existingOrg], []];

      await expect(syncMembershipFromClerk(mockMembershipData)).rejects.toThrow(
        'User not found for Clerk user ID: user_123'
      );
    });

    it('should create a new membership when it does not exist', async () => {
      const existingOrg = {
        id: 'org-uuid',
        clerkOrgId: 'org_123',
        name: 'Test Org',
        slug: 'test-org',
        stripeCustomerId: null,
        plan: 'free',
        createdAt: new Date(),
        updatedAt: new Date(),
      };

      const existingUser = {
        id: 'user-uuid',
        clerkUserId: 'user_123',
        email: 'test@example.com',
        name: 'Test User',
        avatarUrl: null,
        createdAt: new Date(),
        updatedAt: new Date(),
      };

      const newMembership = {
        id: 'membership-uuid',
        orgId: 'org-uuid',
        userId: 'user-uuid',
        role: 'member',
        createdAt: new Date(),
      };

      // Org found, user found, no existing membership
      mockSelectResults = [[existingOrg], [existingUser], []];
      mockInsertResult = [newMembership];

      const result = await syncMembershipFromClerk(mockMembershipData);

      expect(result.created).toBe(true);
      expect(result.membership.role).toBe('member');
    });

    it('should update an existing membership when it exists', async () => {
      const existingOrg = {
        id: 'org-uuid',
        clerkOrgId: 'org_123',
        name: 'Test Org',
        slug: 'test-org',
        stripeCustomerId: null,
        plan: 'free',
        createdAt: new Date(),
        updatedAt: new Date(),
      };

      const existingUser = {
        id: 'user-uuid',
        clerkUserId: 'user_123',
        email: 'test@example.com',
        name: 'Test User',
        avatarUrl: null,
        createdAt: new Date(),
        updatedAt: new Date(),
      };

      const existingMembership = {
        id: 'membership-uuid',
        orgId: 'org-uuid',
        userId: 'user-uuid',
        role: 'member',
        createdAt: new Date(),
      };

      const updatedMembership = {
        ...existingMembership,
        role: 'admin',
      };

      // Org found, user found, membership found
      mockSelectResults = [[existingOrg], [existingUser], [existingMembership]];
      mockUpdateResult = [updatedMembership];

      const result = await syncMembershipFromClerk({
        ...mockMembershipData,
        role: 'admin',
      });

      expect(result.created).toBe(false);
    });
  });

  describe('getOrgByClerkId', () => {
    it('should return organization when found', async () => {
      const org = {
        id: 'uuid-1',
        clerkOrgId: 'org_123',
        name: 'Test Org',
        slug: 'test-org',
        stripeCustomerId: null,
        plan: 'free',
        createdAt: new Date(),
        updatedAt: new Date(),
      };

      mockSelectResults = [[org]];

      const result = await getOrgByClerkId('org_123');

      expect(result).toEqual(org);
    });

    it('should return null when organization not found', async () => {
      mockSelectResults = [[]];

      const result = await getOrgByClerkId('non-existent');

      expect(result).toBeNull();
    });
  });

  describe('getOrgById', () => {
    it('should return organization when found', async () => {
      const org = {
        id: 'uuid-1',
        clerkOrgId: 'org_123',
        name: 'Test Org',
        slug: 'test-org',
        stripeCustomerId: null,
        plan: 'free',
        createdAt: new Date(),
        updatedAt: new Date(),
      };

      mockSelectResults = [[org]];

      const result = await getOrgById('uuid-1');

      expect(result).toEqual(org);
    });

    it('should return null when organization not found', async () => {
      mockSelectResults = [[]];

      const result = await getOrgById('non-existent');

      expect(result).toBeNull();
    });
  });

  describe('getOrgsForUser', () => {
    it('should return organizations for user', async () => {
      const orgs = [
        {
          id: 'uuid-1',
          name: 'Org 1',
          slug: 'org-1',
          clerkOrgId: 'org_1',
          stripeCustomerId: null,
          plan: 'free',
          createdAt: new Date(),
          updatedAt: new Date(),
        },
        {
          id: 'uuid-2',
          name: 'Org 2',
          slug: 'org-2',
          clerkOrgId: 'org_2',
          stripeCustomerId: null,
          plan: 'pro',
          createdAt: new Date(),
          updatedAt: new Date(),
        },
      ];

      mockSelectResults = [orgs];

      const result = await getOrgsForUser('user-uuid');

      expect(result).toEqual(orgs);
      expect(result.length).toBe(2);
    });

    it('should return empty array when user has no organizations', async () => {
      mockSelectResults = [[]];

      const result = await getOrgsForUser('user-uuid');

      expect(result).toEqual([]);
    });
  });

  describe('getMembership', () => {
    it('should return membership when found', async () => {
      const membership = {
        id: 'membership-uuid',
        orgId: 'org-uuid',
        userId: 'user-uuid',
        role: 'member',
        createdAt: new Date(),
      };

      mockSelectResults = [[membership]];

      const result = await getMembership('user-uuid', 'org-uuid');

      expect(result).toEqual(membership);
    });

    it('should return null when membership not found', async () => {
      mockSelectResults = [[]];

      const result = await getMembership('user-uuid', 'org-uuid');

      expect(result).toBeNull();
    });
  });
});
