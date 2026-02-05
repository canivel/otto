/**
 * Tests for PRD routes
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
import { prdsRouter } from './prds.js';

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

// Mock project service
vi.mock('../services/projectService.js', () => ({
  getProjectByIdInOrg: vi.fn(),
}));

// Mock PRD service
vi.mock('../services/prdService.js', () => ({
  getCurrentPrd: vi.fn(),
  getPrdByVersion: vi.fn(),
  listPrdVersions: vi.fn(),
  createOrUpdatePrd: vi.fn(),
  getStoriesByPrdId: vi.fn(),
  validatePrdContent: vi.fn(),
}));

import { getAuth } from '@clerk/express';
import { getUserByClerkId } from '../services/userService.js';
import {
  getOrgByClerkId,
  getMembership,
} from '../services/organizationService.js';
import { getProjectByIdInOrg } from '../services/projectService.js';
import {
  getCurrentPrd,
  getPrdByVersion,
  listPrdVersions,
  createOrUpdatePrd,
  getStoriesByPrdId,
  validatePrdContent,
} from '../services/prdService.js';

describe('PRD routes', () => {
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

  const mockProject = {
    id: 'project-uuid',
    orgId: 'org-uuid',
    name: 'Test Project',
    slug: 'test-project',
    description: 'A test project',
    githubRepoUrl: 'https://github.com/test/repo',
    githubInstallationId: null,
    defaultBranch: 'main',
    defaultAgent: 'claude' as const,
    status: 'active' as const,
    createdAt: new Date(),
    updatedAt: new Date(),
  };

  const mockPrd = {
    id: 'prd-uuid',
    projectId: 'project-uuid',
    version: 1,
    content: {
      version: 1,
      project: 'Test Project',
      stories: [
        {
          id: 'US-001',
          title: 'First story',
          status: 'open',
        },
      ],
    },
    createdAt: new Date(),
    updatedAt: new Date(),
  };

  const mockStory = {
    id: 'story-uuid',
    prdId: 'prd-uuid',
    storyId: 'US-001',
    title: 'First story',
    description: null,
    status: 'open' as const,
    dependsOn: null,
    acceptanceCriteria: null,
    completedAt: null,
    createdAt: new Date(),
    priority: 50,
    pmFeedback: null,
    validationFailures: 0,
    lastValidatedAt: null,
    featureRequestId: null,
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
    // Mount at the nested path with projectId param
    app.use('/api/projects/:projectId/prd', prdsRouter);
  });

  describe('GET /api/projects/:projectId/prd', () => {
    it('should return 401 when not authenticated', async () => {
      mockUnauthenticated();

      const response = await request(app).get('/api/projects/project-uuid/prd');

      expect(response.status).toBe(401);
    });

    it('should return 400 when no org context', async () => {
      mockNoOrgContext();

      const response = await request(app).get('/api/projects/project-uuid/prd');

      expect(response.status).toBe(400);
      expect(response.body).toHaveProperty('error', 'MissingOrgContext');
    });

    it('should return 404 when project not found', async () => {
      mockAuthenticatedWithOrg();
      vi.mocked(getProjectByIdInOrg).mockResolvedValue(null);

      const response = await request(app).get('/api/projects/non-existent/prd');

      expect(response.status).toBe(404);
      expect(response.body).toHaveProperty('error', 'NotFound');
      expect(response.body.message).toContain('Project');
    });

    it('should return 404 when no PRD exists', async () => {
      mockAuthenticatedWithOrg();
      vi.mocked(getProjectByIdInOrg).mockResolvedValue(mockProject);
      vi.mocked(getCurrentPrd).mockResolvedValue(null);

      const response = await request(app).get('/api/projects/project-uuid/prd');

      expect(response.status).toBe(404);
      expect(response.body).toHaveProperty('error', 'NotFound');
      expect(response.body.message).toContain('PRD');
    });

    it('should return current PRD with stories', async () => {
      mockAuthenticatedWithOrg();
      vi.mocked(getProjectByIdInOrg).mockResolvedValue(mockProject);
      vi.mocked(getCurrentPrd).mockResolvedValue(mockPrd as any);
      vi.mocked(getStoriesByPrdId).mockResolvedValue([mockStory]);

      const response = await request(app).get('/api/projects/project-uuid/prd');

      expect(response.status).toBe(200);
      expect(response.body).toHaveProperty('prd');
      expect(response.body.prd.version).toBe(1);
      expect(response.body).toHaveProperty('stories');
      expect(response.body.stories).toHaveLength(1);
      expect(response.body.stories[0].storyId).toBe('US-001');
    });
  });

  describe('POST /api/projects/:projectId/prd', () => {
    const validPrdContent = {
      version: 1,
      project: 'Test Project',
      stories: [
        {
          id: 'US-001',
          title: 'First story',
          status: 'open',
        },
      ],
    };

    it('should return 401 when not authenticated', async () => {
      mockUnauthenticated();

      const response = await request(app)
        .post('/api/projects/project-uuid/prd')
        .send(validPrdContent);

      expect(response.status).toBe(401);
    });

    it('should return 400 when PRD content is invalid', async () => {
      mockAuthenticatedWithOrg();
      vi.mocked(getProjectByIdInOrg).mockResolvedValue(mockProject);
      vi.mocked(validatePrdContent).mockReturnValue({
        valid: false,
        errors: [
          { field: 'version', message: 'version must be a number' },
          { field: 'stories', message: 'stories must be an array' },
        ],
      });

      const response = await request(app)
        .post('/api/projects/project-uuid/prd')
        .send({ invalid: 'content' });

      expect(response.status).toBe(400);
      expect(response.body).toHaveProperty('error', 'ValidationError');
      expect(response.body).toHaveProperty('details');
      expect(response.body.details).toHaveLength(2);
    });

    it('should return 404 when project not found', async () => {
      mockAuthenticatedWithOrg();
      vi.mocked(getProjectByIdInOrg).mockResolvedValue(null);

      const response = await request(app)
        .post('/api/projects/non-existent/prd')
        .send(validPrdContent);

      expect(response.status).toBe(404);
    });

    it('should create PRD and stories successfully', async () => {
      mockAuthenticatedWithOrg();
      vi.mocked(getProjectByIdInOrg).mockResolvedValue(mockProject);
      vi.mocked(validatePrdContent).mockReturnValue({ valid: true, errors: [] });
      vi.mocked(createOrUpdatePrd).mockResolvedValue({
        prd: mockPrd as any,
        stories: [mockStory],
      });

      const response = await request(app)
        .post('/api/projects/project-uuid/prd')
        .send(validPrdContent);

      expect(response.status).toBe(201);
      expect(response.body).toHaveProperty('prd');
      expect(response.body.prd.version).toBe(1);
      expect(response.body).toHaveProperty('stories');
      expect(response.body.stories).toHaveLength(1);
      expect(createOrUpdatePrd).toHaveBeenCalledWith(
        'project-uuid',
        validPrdContent,
        expect.objectContaining({
          userId: 'user-uuid',
          orgId: 'org-uuid',
        })
      );
    });
  });

  describe('GET /api/projects/:projectId/prd/history', () => {
    it('should return 401 when not authenticated', async () => {
      mockUnauthenticated();

      const response = await request(app).get('/api/projects/project-uuid/prd/history');

      expect(response.status).toBe(401);
    });

    it('should return 404 when project not found', async () => {
      mockAuthenticatedWithOrg();
      vi.mocked(getProjectByIdInOrg).mockResolvedValue(null);

      const response = await request(app).get('/api/projects/non-existent/prd/history');

      expect(response.status).toBe(404);
    });

    it('should return PRD version history', async () => {
      mockAuthenticatedWithOrg();
      vi.mocked(getProjectByIdInOrg).mockResolvedValue(mockProject);
      vi.mocked(listPrdVersions).mockResolvedValue({
        versions: [
          { id: 'prd-2', name: 'Main PRD', version: 2, createdAt: new Date() },
          { id: 'prd-1', name: 'Main PRD', version: 1, createdAt: new Date() },
        ],
        total: 2,
      });

      const response = await request(app).get('/api/projects/project-uuid/prd/history');

      expect(response.status).toBe(200);
      expect(response.body).toHaveProperty('versions');
      expect(response.body.versions).toHaveLength(2);
      expect(response.body.versions[0].version).toBe(2);
      expect(response.body.total).toBe(2);
    });

    it('should return empty history for project with no PRDs', async () => {
      mockAuthenticatedWithOrg();
      vi.mocked(getProjectByIdInOrg).mockResolvedValue(mockProject);
      vi.mocked(listPrdVersions).mockResolvedValue({
        versions: [],
        total: 0,
      });

      const response = await request(app).get('/api/projects/project-uuid/prd/history');

      expect(response.status).toBe(200);
      expect(response.body.versions).toHaveLength(0);
      expect(response.body.total).toBe(0);
    });
  });

  describe('GET /api/projects/:projectId/prd/:version', () => {
    it('should return 401 when not authenticated', async () => {
      mockUnauthenticated();

      const response = await request(app).get('/api/projects/project-uuid/prd/1');

      expect(response.status).toBe(401);
    });

    it('should return 400 for invalid version format', async () => {
      mockAuthenticatedWithOrg();
      vi.mocked(getProjectByIdInOrg).mockResolvedValue(mockProject);

      const response = await request(app).get('/api/projects/project-uuid/prd/invalid');

      expect(response.status).toBe(400);
      expect(response.body.message).toContain('positive integer');
    });

    it('should return 400 for negative version', async () => {
      mockAuthenticatedWithOrg();
      vi.mocked(getProjectByIdInOrg).mockResolvedValue(mockProject);

      const response = await request(app).get('/api/projects/project-uuid/prd/-1');

      expect(response.status).toBe(400);
      expect(response.body.message).toContain('positive integer');
    });

    it('should return 404 when version not found', async () => {
      mockAuthenticatedWithOrg();
      vi.mocked(getProjectByIdInOrg).mockResolvedValue(mockProject);
      vi.mocked(getPrdByVersion).mockResolvedValue(null);

      const response = await request(app).get('/api/projects/project-uuid/prd/99');

      expect(response.status).toBe(404);
      expect(response.body.message).toContain('version 99');
    });

    it('should return specific PRD version with stories', async () => {
      mockAuthenticatedWithOrg();
      vi.mocked(getProjectByIdInOrg).mockResolvedValue(mockProject);
      vi.mocked(getPrdByVersion).mockResolvedValue(mockPrd as any);
      vi.mocked(getStoriesByPrdId).mockResolvedValue([mockStory]);

      const response = await request(app).get('/api/projects/project-uuid/prd/1');

      expect(response.status).toBe(200);
      expect(response.body).toHaveProperty('prd');
      expect(response.body.prd.version).toBe(1);
      expect(response.body).toHaveProperty('stories');
      expect(getPrdByVersion).toHaveBeenCalledWith('project-uuid', 1);
    });
  });
});

// Note: validatePrdContent unit tests are in prdService.test.ts
