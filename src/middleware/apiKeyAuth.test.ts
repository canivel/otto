/**
 * API Key authentication middleware tests
 */

/* eslint-disable @typescript-eslint/no-unsafe-argument */
/* eslint-disable @typescript-eslint/no-explicit-any */
/* eslint-disable @typescript-eslint/no-unsafe-assignment */
/* eslint-disable @typescript-eslint/no-unsafe-member-access */
/* eslint-disable @typescript-eslint/explicit-function-return-type */

import { describe, it, expect, beforeEach, vi, type Mock } from 'vitest';
import request from 'supertest';
import express, { Request, Response } from 'express';
import { requireApiKeyOrSession, type ApiKeyAuthRequest } from './apiKeyAuth.js';

// Mock Clerk
vi.mock('@clerk/express', () => ({
  getAuth: vi.fn(() => ({ userId: null })),
}));

vi.mock('../services/userService.js');
vi.mock('../services/apiKeyService.js');
vi.mock('../services/organizationService.js');

import { getAuth } from '@clerk/express';
import { getUserByClerkId, getUserById } from '../services/userService.js';
import { validateApiKey } from '../services/apiKeyService.js';
import {
  getOrgById,
  getOrgByClerkId,
  getMembership,
} from '../services/organizationService.js';

describe('apiKeyAuth middleware', () => {
  let app: express.Application;

  const mockUser = {
    id: 'user-uuid',
    email: 'test@example.com',
    name: 'Test User',
    clerkUserId: 'clerk-user-id',
    avatarUrl: null,
    createdAt: new Date(),
    updatedAt: new Date(),
  };

  const mockOrg = {
    id: 'org-uuid',
    name: 'Test Org',
    slug: 'test-org',
    clerkOrgId: 'clerk-org-id',
    stripeCustomerId: null,
    plan: 'free',
    createdAt: new Date(),
    updatedAt: new Date(),
  };

  const mockMembership = {
    id: 'membership-uuid',
    orgId: 'org-uuid',
    userId: 'user-uuid',
    role: 'admin',
    createdAt: new Date(),
  };

  const mockApiKey = {
    id: 'api-key-uuid',
    userId: 'user-uuid',
    orgId: 'org-uuid',
    name: 'Test API Key',
    keyHash: 'hashed-key',
    lastUsedAt: null,
    expiresAt: null,
    createdAt: new Date(),
  };

  beforeEach(() => {
    vi.resetAllMocks();
    app = express();
    app.use(express.json());
    app.get(
      '/protected',
      requireApiKeyOrSession,
      (req: Request, res: Response) => {
        const authReq = req as ApiKeyAuthRequest;
        res.json({
          user: authReq.user.id,
          org: authReq.org.id,
          authMethod: authReq.authMethod,
        });
      }
    );
  });

  describe('API key authentication', () => {
    it('should authenticate with X-API-Key header', async () => {
      (validateApiKey as Mock).mockResolvedValue({
        valid: true,
        apiKey: mockApiKey,
        userId: 'user-uuid',
        orgId: 'org-uuid',
      });
      (getUserById as Mock).mockResolvedValue(mockUser);
      (getOrgById as Mock).mockResolvedValue(mockOrg);
      (getMembership as Mock).mockResolvedValue(mockMembership);

      const response = await request(app)
        .get('/protected')
        .set('X-API-Key', 'otto_test123');

      expect(response.status).toBe(200);
      expect(response.body.user).toBe('user-uuid');
      expect(response.body.org).toBe('org-uuid');
      expect(response.body.authMethod).toBe('api_key');
    });

    it('should authenticate with Bearer token starting with otto_', async () => {
      (validateApiKey as Mock).mockResolvedValue({
        valid: true,
        apiKey: mockApiKey,
        userId: 'user-uuid',
        orgId: 'org-uuid',
      });
      (getUserById as Mock).mockResolvedValue(mockUser);
      (getOrgById as Mock).mockResolvedValue(mockOrg);
      (getMembership as Mock).mockResolvedValue(mockMembership);

      const response = await request(app)
        .get('/protected')
        .set('Authorization', 'Bearer otto_test123');

      expect(response.status).toBe(200);
      expect(response.body.authMethod).toBe('api_key');
    });

    it('should return 401 for invalid API key', async () => {
      (validateApiKey as Mock).mockResolvedValue({
        valid: false,
        error: 'API key not found',
      });

      const response = await request(app)
        .get('/protected')
        .set('X-API-Key', 'otto_invalid');

      expect(response.status).toBe(401);
      expect(response.body.error).toBe('Unauthorized');
      expect(response.body.message).toContain('API key not found');
    });

    it('should return 401 for expired API key', async () => {
      (validateApiKey as Mock).mockResolvedValue({
        valid: false,
        error: 'API key has expired',
      });

      const response = await request(app)
        .get('/protected')
        .set('X-API-Key', 'otto_expired');

      expect(response.status).toBe(401);
      expect(response.body.message).toContain('expired');
    });

    it('should return 401 if user not found for API key', async () => {
      (validateApiKey as Mock).mockResolvedValue({
        valid: true,
        apiKey: mockApiKey,
        userId: 'user-uuid',
        orgId: 'org-uuid',
      });
      (getUserById as Mock).mockResolvedValue(null);

      const response = await request(app)
        .get('/protected')
        .set('X-API-Key', 'otto_test123');

      expect(response.status).toBe(401);
      expect(response.body.message).toContain('User not found');
    });

    it('should return 401 if org not found for API key', async () => {
      (validateApiKey as Mock).mockResolvedValue({
        valid: true,
        apiKey: mockApiKey,
        userId: 'user-uuid',
        orgId: 'org-uuid',
      });
      (getUserById as Mock).mockResolvedValue(mockUser);
      (getOrgById as Mock).mockResolvedValue(null);

      const response = await request(app)
        .get('/protected')
        .set('X-API-Key', 'otto_test123');

      expect(response.status).toBe(401);
      expect(response.body.message).toContain('Organization not found');
    });

    it('should return 403 if user not member of org', async () => {
      (validateApiKey as Mock).mockResolvedValue({
        valid: true,
        apiKey: mockApiKey,
        userId: 'user-uuid',
        orgId: 'org-uuid',
      });
      (getUserById as Mock).mockResolvedValue(mockUser);
      (getOrgById as Mock).mockResolvedValue(mockOrg);
      (getMembership as Mock).mockResolvedValue(null);

      const response = await request(app)
        .get('/protected')
        .set('X-API-Key', 'otto_test123');

      expect(response.status).toBe(403);
      expect(response.body.message).toContain('not a member');
    });
  });

  describe('Clerk session authentication', () => {
    it('should authenticate with Clerk session', async () => {
      (getAuth as Mock).mockReturnValue({
        userId: 'clerk-user-id',
        orgId: 'clerk-org-id',
      });
      (getUserByClerkId as Mock).mockResolvedValue(mockUser);
      (getOrgByClerkId as Mock).mockResolvedValue(mockOrg);
      (getMembership as Mock).mockResolvedValue(mockMembership);

      const response = await request(app).get('/protected');

      expect(response.status).toBe(200);
      expect(response.body.user).toBe('user-uuid');
      expect(response.body.org).toBe('org-uuid');
      expect(response.body.authMethod).toBe('clerk');
    });

    it('should return 401 for missing Clerk session', async () => {
      (getAuth as Mock).mockReturnValue({ userId: null });

      const response = await request(app).get('/protected');

      expect(response.status).toBe(401);
      expect(response.body.message).toContain('session');
    });

    it('should return 401 if user not synced', async () => {
      (getAuth as Mock).mockReturnValue({
        userId: 'clerk-user-id',
        orgId: 'clerk-org-id',
      });
      (getUserByClerkId as Mock).mockResolvedValue(null);

      const response = await request(app).get('/protected');

      expect(response.status).toBe(401);
      expect(response.body.error).toBe('UserNotFound');
    });

    it('should return 400 if no org context in Clerk session', async () => {
      (getAuth as Mock).mockReturnValue({
        userId: 'clerk-user-id',
        orgId: null,
      });
      (getUserByClerkId as Mock).mockResolvedValue(mockUser);

      const response = await request(app).get('/protected');

      expect(response.status).toBe(400);
      expect(response.body.error).toBe('MissingOrgContext');
    });

    it('should use x-org-id header as fallback', async () => {
      (getAuth as Mock).mockReturnValue({
        userId: 'clerk-user-id',
        orgId: null,
      });
      (getUserByClerkId as Mock).mockResolvedValue(mockUser);
      (getOrgById as Mock).mockResolvedValue(mockOrg);
      (getMembership as Mock).mockResolvedValue(mockMembership);

      const response = await request(app)
        .get('/protected')
        .set('x-org-id', 'org-uuid');

      expect(response.status).toBe(200);
      expect(response.body.org).toBe('org-uuid');
    });

    it('should return 404 if org not found', async () => {
      (getAuth as Mock).mockReturnValue({
        userId: 'clerk-user-id',
        orgId: 'clerk-org-id',
      });
      (getUserByClerkId as Mock).mockResolvedValue(mockUser);
      (getOrgByClerkId as Mock).mockResolvedValue(null);

      const response = await request(app).get('/protected');

      expect(response.status).toBe(404);
      expect(response.body.error).toBe('OrgNotFound');
    });

    it('should return 403 if user not member of org via Clerk', async () => {
      (getAuth as Mock).mockReturnValue({
        userId: 'clerk-user-id',
        orgId: 'clerk-org-id',
      });
      (getUserByClerkId as Mock).mockResolvedValue(mockUser);
      (getOrgByClerkId as Mock).mockResolvedValue(mockOrg);
      (getMembership as Mock).mockResolvedValue(null);

      const response = await request(app).get('/protected');

      expect(response.status).toBe(403);
      expect(response.body.message).toContain('not a member');
    });
  });

  describe('Auth method precedence', () => {
    it('should prefer API key over Clerk session when both present', async () => {
      // API key auth should be checked first
      (validateApiKey as Mock).mockResolvedValue({
        valid: true,
        apiKey: mockApiKey,
        userId: 'user-uuid',
        orgId: 'org-uuid',
      });
      (getUserById as Mock).mockResolvedValue(mockUser);
      (getOrgById as Mock).mockResolvedValue(mockOrg);
      (getMembership as Mock).mockResolvedValue(mockMembership);

      const response = await request(app)
        .get('/protected')
        .set('X-API-Key', 'otto_test123');

      expect(response.status).toBe(200);
      expect(response.body.authMethod).toBe('api_key');
      // Clerk should not be called when API key is valid
      expect(getAuth).not.toHaveBeenCalled();
    });

    it('should not treat non-otto Bearer tokens as API keys', async () => {
      // Regular Bearer tokens (not starting with otto_) should fall through to Clerk
      (getAuth as Mock).mockReturnValue({
        userId: 'clerk-user-id',
        orgId: 'clerk-org-id',
      });
      (getUserByClerkId as Mock).mockResolvedValue(mockUser);
      (getOrgByClerkId as Mock).mockResolvedValue(mockOrg);
      (getMembership as Mock).mockResolvedValue(mockMembership);

      const response = await request(app)
        .get('/protected')
        .set('Authorization', 'Bearer clerk-token-not-api-key');

      expect(response.status).toBe(200);
      expect(response.body.authMethod).toBe('clerk');
      // validateApiKey should not be called for non-otto tokens
      expect(validateApiKey).not.toHaveBeenCalled();
    });
  });
});
