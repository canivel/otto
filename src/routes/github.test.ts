/**
 * Tests for GitHub routes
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
import { githubRouter } from './github.js';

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
  getOrgByClerkId: vi.fn(),
  getOrgById: vi.fn(),
  getMembership: vi.fn(),
}));

// Mock github service
vi.mock('../services/githubService.js', () => ({
  getGitHubAppConfig: vi.fn(),
  getInstallUrl: vi.fn(),
  getInstallationByOrgId: vi.fn(),
  listInstallationRepos: vi.fn(),
  storeInstallation: vi.fn(),
}));

import { getAuth } from '@clerk/express';
import { getUserByClerkId } from '../services/userService.js';
import {
  getOrgByClerkId,
  getMembership,
} from '../services/organizationService.js';
import {
  getGitHubAppConfig,
  getInstallUrl,
  getInstallationByOrgId,
  listInstallationRepos,
  storeInstallation,
} from '../services/githubService.js';

describe('github routes', () => {
  let app: express.Application;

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
    clerkOrgId: 'org_clerk_123',
    stripeCustomerId: null,
    plan: 'free' as const,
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

  const mockInstallation = {
    id: 'installation-uuid',
    orgId: 'org-uuid',
    installationId: 12345678,
    accountLogin: 'test-org-github',
    accountType: 'Organization',
    permissions: { contents: 'read', metadata: 'read' },
    createdAt: new Date(),
  };

  const mockAuthenticatedWithOrg = () => {
    vi.mocked(getAuth).mockReturnValue({
      userId: 'user_123',
      sessionId: 'sess_123',
      sessionClaims: null,
      actor: null,
      orgId: 'org_clerk_123',
      orgRole: 'org:admin',
      orgSlug: 'test-org',
      orgPermissions: null,
      factorVerificationAge: null,
      sessionStatus: 'active',
      tokenType: 'session',
      isAuthenticated: true,
      getToken: vi.fn(),
      has: vi.fn(),
      debug: vi.fn(),
    } as any);

    vi.mocked(getUserByClerkId).mockResolvedValue(mockUser);
    vi.mocked(getOrgByClerkId).mockResolvedValue(mockOrg);
    vi.mocked(getMembership).mockResolvedValue(mockMembership);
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

  const mockNoOrgContext = () => {
    vi.mocked(getAuth).mockReturnValue({
      userId: 'user_123',
      sessionId: 'sess_123',
      sessionClaims: null,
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
    } as any);

    vi.mocked(getUserByClerkId).mockResolvedValue(mockUser);
  };

  beforeEach(() => {
    vi.clearAllMocks();
    app = express();
    app.use(express.json());
    app.use('/api/github', githubRouter);
  });

  describe('GET /api/github/install-url', () => {
    it('should return 401 when not authenticated', async () => {
      mockUnauthenticated();

      const response = await request(app).get('/api/github/install-url');

      expect(response.status).toBe(401);
    });

    it('should return 400 when no org context', async () => {
      mockNoOrgContext();

      const response = await request(app).get('/api/github/install-url');

      expect(response.status).toBe(400);
      expect(response.body).toHaveProperty('error', 'MissingOrgContext');
    });

    it('should return 503 when GitHub is not configured', async () => {
      mockAuthenticatedWithOrg();
      vi.mocked(getGitHubAppConfig).mockReturnValue(null);

      const response = await request(app).get('/api/github/install-url');

      expect(response.status).toBe(503);
      expect(response.body).toHaveProperty('error', 'GitHubNotConfigured');
    });

    it('should return install URL when configured', async () => {
      mockAuthenticatedWithOrg();
      vi.mocked(getGitHubAppConfig).mockReturnValue({
        appId: '12345',
        privateKey: 'test-key',
        clientId: 'client_id',
        clientSecret: 'client_secret',
      });
      vi.mocked(getInstallUrl).mockReturnValue('https://github.com/apps');

      const response = await request(app).get('/api/github/install-url');

      expect(response.status).toBe(200);
      expect(response.body).toHaveProperty('installUrl');
      expect(response.body.installUrl).toContain('https://github.com/apps');
      expect(response.body.installUrl).toContain('state=');
    });
  });

  describe('GET /api/github/callback', () => {
    it('should return 400 when installation_id is missing', async () => {
      const response = await request(app).get('/api/github/callback');

      expect(response.status).toBe(400);
      expect(response.body).toHaveProperty('error', 'ValidationError');
      expect(response.body.message).toContain('installation_id');
    });

    it('should return 400 when installation_id is invalid', async () => {
      const response = await request(app)
        .get('/api/github/callback')
        .query({ installation_id: 'not-a-number' });

      expect(response.status).toBe(400);
      expect(response.body).toHaveProperty('error', 'ValidationError');
    });

    it('should store installation on install action with state', async () => {
      const state = Buffer.from(JSON.stringify({ orgId: 'org-uuid' })).toString('base64url');
      vi.mocked(getGitHubAppConfig).mockReturnValue({
        appId: '12345',
        privateKey: 'test-key',
        clientId: 'client_id',
        clientSecret: 'client_secret',
      });
      vi.mocked(storeInstallation).mockResolvedValue(mockInstallation);

      const response = await request(app)
        .get('/api/github/callback')
        .query({
          installation_id: '12345678',
          setup_action: 'install',
          state,
        });

      expect(response.status).toBe(200);
      expect(response.body).toHaveProperty('success', true);
      expect(response.body.installation.installationId).toBe(12345678);
      expect(storeInstallation).toHaveBeenCalledWith('org-uuid', expect.objectContaining({
        installationId: 12345678,
      }));
    });

    it('should handle update action', async () => {
      const state = Buffer.from(JSON.stringify({ orgId: 'org-uuid' })).toString('base64url');
      vi.mocked(getGitHubAppConfig).mockReturnValue({
        appId: '12345',
        privateKey: 'test-key',
        clientId: 'client_id',
        clientSecret: 'client_secret',
      });
      vi.mocked(storeInstallation).mockResolvedValue(mockInstallation);

      const response = await request(app)
        .get('/api/github/callback')
        .query({
          installation_id: '12345678',
          setup_action: 'update',
          state,
        });

      expect(response.status).toBe(200);
      expect(response.body.message).toContain('updated');
    });

    it('should handle request action', async () => {
      const state = Buffer.from(JSON.stringify({ orgId: 'org-uuid' })).toString('base64url');

      const response = await request(app)
        .get('/api/github/callback')
        .query({
          installation_id: '12345678',
          setup_action: 'request',
          state,
        });

      expect(response.status).toBe(200);
      expect(response.body).toHaveProperty('success', false);
      expect(response.body.message).toContain('administrator');
    });
  });

  describe('GET /api/github/repos', () => {
    it('should return 401 when not authenticated', async () => {
      mockUnauthenticated();

      const response = await request(app).get('/api/github/repos');

      expect(response.status).toBe(401);
    });

    it('should return 400 when no org context', async () => {
      mockNoOrgContext();

      const response = await request(app).get('/api/github/repos');

      expect(response.status).toBe(400);
      expect(response.body).toHaveProperty('error', 'MissingOrgContext');
    });

    it('should return 403 when no installation found', async () => {
      mockAuthenticatedWithOrg();
      vi.mocked(getInstallationByOrgId).mockResolvedValue(null);

      const response = await request(app).get('/api/github/repos');

      expect(response.status).toBe(403);
      expect(response.body).toHaveProperty('error', 'NoInstallation');
    });

    it('should list repos when installation exists', async () => {
      mockAuthenticatedWithOrg();
      vi.mocked(getInstallationByOrgId).mockResolvedValue(mockInstallation);

      const mockRepos = [
        {
          id: 1,
          name: 'test-repo',
          fullName: 'test-org/test-repo',
          private: false,
          description: 'A test repository',
          htmlUrl: 'https://github.com/test-org/test-repo',
          cloneUrl: 'https://github.com/test-org/test-repo.git',
          defaultBranch: 'main',
          owner: {
            login: 'test-org',
            avatarUrl: 'https://avatars.githubusercontent.com/u/1234',
          },
        },
      ];
      vi.mocked(listInstallationRepos).mockResolvedValue(mockRepos);

      const response = await request(app).get('/api/github/repos');

      expect(response.status).toBe(200);
      expect(response.body).toHaveProperty('repos');
      expect(response.body.repos).toHaveLength(1);
      expect(response.body.repos[0].name).toBe('test-repo');
      expect(response.body.total).toBe(1);
      expect(listInstallationRepos).toHaveBeenCalledWith(12345678);
    });

    it('should return 403 for GitHub access errors', async () => {
      mockAuthenticatedWithOrg();
      vi.mocked(getInstallationByOrgId).mockResolvedValue(mockInstallation);
      vi.mocked(listInstallationRepos).mockRejectedValue(new Error('Bad credentials'));

      const response = await request(app).get('/api/github/repos');

      expect(response.status).toBe(403);
      expect(response.body).toHaveProperty('error', 'AccessDenied');
    });
  });

  describe('GET /api/github/installation', () => {
    it('should return 401 when not authenticated', async () => {
      mockUnauthenticated();

      const response = await request(app).get('/api/github/installation');

      expect(response.status).toBe(401);
    });

    it('should return installed: false when no installation', async () => {
      mockAuthenticatedWithOrg();
      vi.mocked(getInstallationByOrgId).mockResolvedValue(null);

      const response = await request(app).get('/api/github/installation');

      expect(response.status).toBe(200);
      expect(response.body).toHaveProperty('installed', false);
    });

    it('should return installation details when installed', async () => {
      mockAuthenticatedWithOrg();
      vi.mocked(getInstallationByOrgId).mockResolvedValue(mockInstallation);

      const response = await request(app).get('/api/github/installation');

      expect(response.status).toBe(200);
      expect(response.body).toHaveProperty('installed', true);
      expect(response.body.installation.installationId).toBe(12345678);
      expect(response.body.installation.accountLogin).toBe('test-org-github');
    });
  });
});
