/**
 * Tests for organization context middleware
 */

/* eslint-disable @typescript-eslint/no-unsafe-argument */
/* eslint-disable @typescript-eslint/no-unsafe-member-access */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import express from 'express';
import { requireOrgContext, type OrgContextRequest } from './orgContext.js';

// Mock @clerk/express getAuth function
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
  getOrgByClerkId: vi.fn(),
  getOrgById: vi.fn(),
  getMembership: vi.fn(),
}));

import { getAuth } from '@clerk/express';
import { getUserByClerkId } from '../services/userService.js';
import { getOrgByClerkId, getOrgById, getMembership } from '../services/organizationService.js';

const mockUser = {
  id: 'user-uuid-123',
  email: 'test@example.com',
  name: 'Test User',
  clerkUserId: 'clerk_user_123',
  avatarUrl: null,
  createdAt: new Date(),
  updatedAt: new Date(),
};

const mockOrg = {
  id: 'org-uuid-456',
  name: 'Test Org',
  slug: 'test-org',
  clerkOrgId: 'org_clerk_456',
  stripeCustomerId: null,
  plan: 'free' as const,
  createdAt: new Date(),
  updatedAt: new Date(),
};

const mockMembership = {
  id: 'membership-uuid-789',
  orgId: 'org-uuid-456',
  userId: 'user-uuid-123',
  role: 'member' as const,
  createdAt: new Date(),
};

describe('requireOrgContext middleware', () => {
  let app: express.Application;

  beforeEach(() => {
    vi.clearAllMocks();
    app = express();
    app.use(express.json());
  });

  it('should return 401 when no session is present', async () => {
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
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    } as any);

    app.get('/protected', requireOrgContext, (_req, res) => {
      res.json({ message: 'protected' });
    });

    const response = await request(app).get('/protected');

    expect(response.status).toBe(401);
    expect(response.body).toHaveProperty('error', 'Unauthorized');
    expect(response.body).toHaveProperty('message', 'Authentication required');
  });

  it('should return 401 when user not found in local database', async () => {
    vi.mocked(getAuth).mockReturnValue({
      userId: 'clerk_user_123',
      sessionId: 'sess_123',
      sessionClaims: { sub: 'clerk_user_123' },
      actor: null,
      orgId: 'org_clerk_456',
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
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    } as any);

    vi.mocked(getUserByClerkId).mockResolvedValue(null);

    app.get('/protected', requireOrgContext, (_req, res) => {
      res.json({ message: 'protected' });
    });

    const response = await request(app).get('/protected');

    expect(response.status).toBe(401);
    expect(response.body).toHaveProperty('error', 'UserNotFound');
  });

  it('should return 400 when no org context is provided', async () => {
    vi.mocked(getAuth).mockReturnValue({
      userId: 'clerk_user_123',
      sessionId: 'sess_123',
      sessionClaims: { sub: 'clerk_user_123' },
      actor: null,
      orgId: null,
      orgRole: null,
      orgSlug: null,
      orgPermissions: null,
      factorVerificationAge: null,
      sessionStatus: 'active',
      tokenType: 'session',
      isAuthenticated: true,
      getToken: vi.fn(),
      has: vi.fn(),
      debug: vi.fn(),
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    } as any);

    vi.mocked(getUserByClerkId).mockResolvedValue(mockUser);

    app.get('/protected', requireOrgContext, (_req, res) => {
      res.json({ message: 'protected' });
    });

    const response = await request(app).get('/protected');

    expect(response.status).toBe(400);
    expect(response.body).toHaveProperty('error', 'MissingOrgContext');
    expect(response.body).toHaveProperty(
      'message',
      'Organization context required. Set via Clerk session or x-org-id header.'
    );
  });

  it('should return 404 when organization not found', async () => {
    vi.mocked(getAuth).mockReturnValue({
      userId: 'clerk_user_123',
      sessionId: 'sess_123',
      sessionClaims: { sub: 'clerk_user_123' },
      actor: null,
      orgId: 'org_clerk_456',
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
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    } as any);

    vi.mocked(getUserByClerkId).mockResolvedValue(mockUser);
    vi.mocked(getOrgByClerkId).mockResolvedValue(null);

    app.get('/protected', requireOrgContext, (_req, res) => {
      res.json({ message: 'protected' });
    });

    const response = await request(app).get('/protected');

    expect(response.status).toBe(404);
    expect(response.body).toHaveProperty('error', 'OrgNotFound');
  });

  it('should return 403 when user is not a member of the organization', async () => {
    vi.mocked(getAuth).mockReturnValue({
      userId: 'clerk_user_123',
      sessionId: 'sess_123',
      sessionClaims: { sub: 'clerk_user_123' },
      actor: null,
      orgId: 'org_clerk_456',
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
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    } as any);

    vi.mocked(getUserByClerkId).mockResolvedValue(mockUser);
    vi.mocked(getOrgByClerkId).mockResolvedValue(mockOrg);
    vi.mocked(getMembership).mockResolvedValue(null);

    app.get('/protected', requireOrgContext, (_req, res) => {
      res.json({ message: 'protected' });
    });

    const response = await request(app).get('/protected');

    expect(response.status).toBe(403);
    expect(response.body).toHaveProperty('error', 'Forbidden');
    expect(response.body).toHaveProperty('message', 'You are not a member of this organization');
  });

  it('should attach user, org, and membership to request when valid session with org', async () => {
    vi.mocked(getAuth).mockReturnValue({
      userId: 'clerk_user_123',
      sessionId: 'sess_123',
      sessionClaims: { sub: 'clerk_user_123' },
      actor: null,
      orgId: 'org_clerk_456',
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
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    } as any);

    vi.mocked(getUserByClerkId).mockResolvedValue(mockUser);
    vi.mocked(getOrgByClerkId).mockResolvedValue(mockOrg);
    vi.mocked(getMembership).mockResolvedValue(mockMembership);

    app.get('/protected', requireOrgContext, (req, res) => {
      const orgReq = req as OrgContextRequest;
      res.json({
        user: { id: orgReq.user.id, email: orgReq.user.email },
        org: { id: orgReq.org.id, name: orgReq.org.name },
        membership: { id: orgReq.membership.id, role: orgReq.membership.role },
      });
    });

    const response = await request(app).get('/protected');

    expect(response.status).toBe(200);
    expect(response.body.user).toEqual({ id: mockUser.id, email: mockUser.email });
    expect(response.body.org).toEqual({ id: mockOrg.id, name: mockOrg.name });
    expect(response.body.membership).toEqual({ id: mockMembership.id, role: mockMembership.role });
  });

  it('should use x-org-id header when no Clerk org in session', async () => {
    vi.mocked(getAuth).mockReturnValue({
      userId: 'clerk_user_123',
      sessionId: 'sess_123',
      sessionClaims: { sub: 'clerk_user_123' },
      actor: null,
      orgId: null,
      orgRole: null,
      orgSlug: null,
      orgPermissions: null,
      factorVerificationAge: null,
      sessionStatus: 'active',
      tokenType: 'session',
      isAuthenticated: true,
      getToken: vi.fn(),
      has: vi.fn(),
      debug: vi.fn(),
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    } as any);

    vi.mocked(getUserByClerkId).mockResolvedValue(mockUser);
    vi.mocked(getOrgById).mockResolvedValue(mockOrg);
    vi.mocked(getMembership).mockResolvedValue(mockMembership);

    app.get('/protected', requireOrgContext, (req, res) => {
      const orgReq = req as OrgContextRequest;
      res.json({ orgId: orgReq.org.id });
    });

    const response = await request(app)
      .get('/protected')
      .set('x-org-id', 'org-uuid-456');

    expect(response.status).toBe(200);
    expect(response.body).toHaveProperty('orgId', mockOrg.id);
    expect(vi.mocked(getOrgById)).toHaveBeenCalledWith('org-uuid-456');
  });

  it('should try clerkOrgId lookup if header id not found as UUID', async () => {
    vi.mocked(getAuth).mockReturnValue({
      userId: 'clerk_user_123',
      sessionId: 'sess_123',
      sessionClaims: { sub: 'clerk_user_123' },
      actor: null,
      orgId: null,
      orgRole: null,
      orgSlug: null,
      orgPermissions: null,
      factorVerificationAge: null,
      sessionStatus: 'active',
      tokenType: 'session',
      isAuthenticated: true,
      getToken: vi.fn(),
      has: vi.fn(),
      debug: vi.fn(),
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    } as any);

    vi.mocked(getUserByClerkId).mockResolvedValue(mockUser);
    vi.mocked(getOrgById).mockResolvedValue(null); // Not found as UUID
    vi.mocked(getOrgByClerkId).mockResolvedValue(mockOrg); // Found as Clerk ID
    vi.mocked(getMembership).mockResolvedValue(mockMembership);

    app.get('/protected', requireOrgContext, (req, res) => {
      const orgReq = req as OrgContextRequest;
      res.json({ orgId: orgReq.org.id });
    });

    const response = await request(app)
      .get('/protected')
      .set('x-org-id', 'org_clerk_456');

    expect(response.status).toBe(200);
    expect(response.body).toHaveProperty('orgId', mockOrg.id);
    expect(vi.mocked(getOrgById)).toHaveBeenCalledWith('org_clerk_456');
    expect(vi.mocked(getOrgByClerkId)).toHaveBeenCalledWith('org_clerk_456');
  });

  it('should prefer Clerk session org over x-org-id header', async () => {
    vi.mocked(getAuth).mockReturnValue({
      userId: 'clerk_user_123',
      sessionId: 'sess_123',
      sessionClaims: { sub: 'clerk_user_123' },
      actor: null,
      orgId: 'org_clerk_456',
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
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    } as any);

    vi.mocked(getUserByClerkId).mockResolvedValue(mockUser);
    vi.mocked(getOrgByClerkId).mockResolvedValue(mockOrg);
    vi.mocked(getMembership).mockResolvedValue(mockMembership);

    app.get('/protected', requireOrgContext, (req, res) => {
      const orgReq = req as OrgContextRequest;
      res.json({ orgId: orgReq.org.id });
    });

    const response = await request(app)
      .get('/protected')
      .set('x-org-id', 'different-org-id');

    expect(response.status).toBe(200);
    // Should use Clerk session org, not header
    expect(vi.mocked(getOrgByClerkId)).toHaveBeenCalledWith('org_clerk_456');
    expect(vi.mocked(getOrgById)).not.toHaveBeenCalled();
  });

  it('should handle service errors gracefully', async () => {
    vi.mocked(getAuth).mockReturnValue({
      userId: 'clerk_user_123',
      sessionId: 'sess_123',
      sessionClaims: { sub: 'clerk_user_123' },
      actor: null,
      orgId: 'org_clerk_456',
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
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    } as any);

    vi.mocked(getUserByClerkId).mockRejectedValue(new Error('Database error'));

    app.get('/protected', requireOrgContext, (_req, res) => {
      res.json({ message: 'protected' });
    });

    const response = await request(app).get('/protected');

    expect(response.status).toBe(500);
    expect(response.body).toHaveProperty('error', 'OrgContextError');
    expect(response.body).toHaveProperty('message', 'Database error');
  });

  it('should ignore empty x-org-id header', async () => {
    vi.mocked(getAuth).mockReturnValue({
      userId: 'clerk_user_123',
      sessionId: 'sess_123',
      sessionClaims: { sub: 'clerk_user_123' },
      actor: null,
      orgId: null,
      orgRole: null,
      orgSlug: null,
      orgPermissions: null,
      factorVerificationAge: null,
      sessionStatus: 'active',
      tokenType: 'session',
      isAuthenticated: true,
      getToken: vi.fn(),
      has: vi.fn(),
      debug: vi.fn(),
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    } as any);

    vi.mocked(getUserByClerkId).mockResolvedValue(mockUser);

    app.get('/protected', requireOrgContext, (_req, res) => {
      res.json({ message: 'protected' });
    });

    const response = await request(app)
      .get('/protected')
      .set('x-org-id', '   ');

    expect(response.status).toBe(400);
    expect(response.body).toHaveProperty('error', 'MissingOrgContext');
  });
});
