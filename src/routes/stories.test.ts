/**
 * Tests for Story routes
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
import { storiesRouter } from './stories.js';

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

// Mock story service
vi.mock('../services/storyService.js', () => ({
  listStories: vi.fn(),
  getStory: vi.fn(),
  updateStory: vi.fn(),
  isValidStatus: vi.fn((status) =>
    ['open', 'in_progress', 'done', 'blocked'].includes(status as string)
  ),
}));

import { getAuth } from '@clerk/express';
import { getUserByClerkId } from '../services/userService.js';
import {
  getOrgByClerkId,
  getMembership,
} from '../services/organizationService.js';
import { getProjectByIdInOrg } from '../services/projectService.js';
import {
  listStories,
  getStory,
  updateStory,
} from '../services/storyService.js';

describe('Story routes', () => {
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

  const mockStory = {
    id: 'story-uuid',
    prdId: 'prd-uuid',
    storyId: 'US-001',
    title: 'First story',
    description: 'Description of first story',
    status: 'open' as const,
    dependsOn: null,
    acceptanceCriteria: ['AC 1', 'AC 2'],
    completedAt: null,
    createdAt: new Date(),
    priority: 50,
    pmFeedback: null,
    validationFailures: 0,
    lastValidatedAt: null,
    featureRequestId: null,
  };

  const mockStoryWithDeps = {
    ...mockStory,
    storyId: 'US-002',
    title: 'Second story',
    dependsOn: ['US-001'],
    resolvedDependencies: [
      { storyId: 'US-001', title: 'First story', status: 'open' as const },
    ],
    blockedBy: ['US-001'],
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
    app.use('/api/projects/:projectId/stories', storiesRouter);
  });

  describe('GET /api/projects/:projectId/stories', () => {
    it('should return 401 when not authenticated', async () => {
      mockUnauthenticated();

      const response = await request(app).get('/api/projects/project-uuid/stories');

      expect(response.status).toBe(401);
    });

    it('should return 400 when no org context', async () => {
      mockNoOrgContext();

      const response = await request(app).get('/api/projects/project-uuid/stories');

      expect(response.status).toBe(400);
      expect(response.body).toHaveProperty('error', 'MissingOrgContext');
    });

    it('should return 404 when project not found', async () => {
      mockAuthenticatedWithOrg();
      vi.mocked(getProjectByIdInOrg).mockResolvedValue(null);

      const response = await request(app).get('/api/projects/non-existent/stories');

      expect(response.status).toBe(404);
      expect(response.body).toHaveProperty('error', 'NotFound');
      expect(response.body.message).toContain('Project');
    });

    it('should return empty list when no stories', async () => {
      mockAuthenticatedWithOrg();
      vi.mocked(getProjectByIdInOrg).mockResolvedValue(mockProject);
      vi.mocked(listStories).mockResolvedValue({ stories: [], total: 0 });

      const response = await request(app).get('/api/projects/project-uuid/stories');

      expect(response.status).toBe(200);
      expect(response.body).toHaveProperty('stories');
      expect(response.body.stories).toHaveLength(0);
      expect(response.body.total).toBe(0);
    });

    it('should return all stories without filter', async () => {
      mockAuthenticatedWithOrg();
      vi.mocked(getProjectByIdInOrg).mockResolvedValue(mockProject);
      vi.mocked(listStories).mockResolvedValue({
        stories: [mockStory, mockStoryWithDeps],
        total: 2,
      });

      const response = await request(app).get('/api/projects/project-uuid/stories');

      expect(response.status).toBe(200);
      expect(response.body.stories).toHaveLength(2);
      expect(response.body.stories[0].storyId).toBe('US-001');
      expect(response.body.stories[1].storyId).toBe('US-002');
      expect(listStories).toHaveBeenCalledWith({
        projectId: 'project-uuid',
        status: undefined,
      });
    });

    it('should filter by single status', async () => {
      mockAuthenticatedWithOrg();
      vi.mocked(getProjectByIdInOrg).mockResolvedValue(mockProject);
      vi.mocked(listStories).mockResolvedValue({
        stories: [mockStory],
        total: 1,
      });

      const response = await request(app).get(
        '/api/projects/project-uuid/stories?status=open'
      );

      expect(response.status).toBe(200);
      expect(listStories).toHaveBeenCalledWith({
        projectId: 'project-uuid',
        status: 'open',
      });
    });

    it('should filter by multiple statuses', async () => {
      mockAuthenticatedWithOrg();
      vi.mocked(getProjectByIdInOrg).mockResolvedValue(mockProject);
      vi.mocked(listStories).mockResolvedValue({
        stories: [mockStory],
        total: 1,
      });

      const response = await request(app).get(
        '/api/projects/project-uuid/stories?status=open,done'
      );

      expect(response.status).toBe(200);
      expect(listStories).toHaveBeenCalledWith({
        projectId: 'project-uuid',
        status: ['open', 'done'],
      });
    });

    it('should ignore invalid status filter', async () => {
      mockAuthenticatedWithOrg();
      vi.mocked(getProjectByIdInOrg).mockResolvedValue(mockProject);
      vi.mocked(listStories).mockResolvedValue({
        stories: [],
        total: 0,
      });

      const response = await request(app).get(
        '/api/projects/project-uuid/stories?status=invalid'
      );

      expect(response.status).toBe(200);
      expect(listStories).toHaveBeenCalledWith({
        projectId: 'project-uuid',
        status: undefined,
      });
    });

    it('should include dependency resolution in response', async () => {
      mockAuthenticatedWithOrg();
      vi.mocked(getProjectByIdInOrg).mockResolvedValue(mockProject);
      vi.mocked(listStories).mockResolvedValue({
        stories: [mockStoryWithDeps],
        total: 1,
      });

      const response = await request(app).get('/api/projects/project-uuid/stories');

      expect(response.status).toBe(200);
      expect(response.body.stories[0]).toHaveProperty('resolvedDependencies');
      expect(response.body.stories[0].resolvedDependencies).toHaveLength(1);
      expect(response.body.stories[0]).toHaveProperty('blockedBy');
      expect(response.body.stories[0].blockedBy).toContain('US-001');
    });
  });

  describe('GET /api/projects/:projectId/stories/:storyId', () => {
    it('should return 401 when not authenticated', async () => {
      mockUnauthenticated();

      const response = await request(app).get(
        '/api/projects/project-uuid/stories/US-001'
      );

      expect(response.status).toBe(401);
    });

    it('should return 404 when project not found', async () => {
      mockAuthenticatedWithOrg();
      vi.mocked(getProjectByIdInOrg).mockResolvedValue(null);

      const response = await request(app).get(
        '/api/projects/non-existent/stories/US-001'
      );

      expect(response.status).toBe(404);
      expect(response.body.message).toContain('Project');
    });

    it('should return 404 when story not found', async () => {
      mockAuthenticatedWithOrg();
      vi.mocked(getProjectByIdInOrg).mockResolvedValue(mockProject);
      vi.mocked(getStory).mockResolvedValue(null);

      const response = await request(app).get(
        '/api/projects/project-uuid/stories/US-999'
      );

      expect(response.status).toBe(404);
      expect(response.body).toHaveProperty('error', 'NotFound');
      expect(response.body.message).toContain('US-999');
    });

    it('should return story with full details', async () => {
      mockAuthenticatedWithOrg();
      vi.mocked(getProjectByIdInOrg).mockResolvedValue(mockProject);
      vi.mocked(getStory).mockResolvedValue(mockStory);

      const response = await request(app).get(
        '/api/projects/project-uuid/stories/US-001'
      );

      expect(response.status).toBe(200);
      expect(response.body).toHaveProperty('story');
      expect(response.body.story.storyId).toBe('US-001');
      expect(response.body.story.title).toBe('First story');
      expect(response.body.story.description).toBe('Description of first story');
      expect(response.body.story.acceptanceCriteria).toEqual(['AC 1', 'AC 2']);
      expect(getStory).toHaveBeenCalledWith('project-uuid', 'US-001');
    });

    it('should return story with resolved dependencies', async () => {
      mockAuthenticatedWithOrg();
      vi.mocked(getProjectByIdInOrg).mockResolvedValue(mockProject);
      vi.mocked(getStory).mockResolvedValue(mockStoryWithDeps);

      const response = await request(app).get(
        '/api/projects/project-uuid/stories/US-002'
      );

      expect(response.status).toBe(200);
      expect(response.body.story).toHaveProperty('resolvedDependencies');
      expect(response.body.story).toHaveProperty('blockedBy');
    });
  });

  describe('PATCH /api/projects/:projectId/stories/:storyId', () => {
    it('should return 401 when not authenticated', async () => {
      mockUnauthenticated();

      const response = await request(app)
        .patch('/api/projects/project-uuid/stories/US-001')
        .send({ status: 'done' });

      expect(response.status).toBe(401);
    });

    it('should return 400 for invalid status', async () => {
      mockAuthenticatedWithOrg();
      vi.mocked(getProjectByIdInOrg).mockResolvedValue(mockProject);

      const response = await request(app)
        .patch('/api/projects/project-uuid/stories/US-001')
        .send({ status: 'invalid_status' });

      expect(response.status).toBe(400);
      expect(response.body).toHaveProperty('error', 'ValidationError');
      expect(response.body.message).toContain('Invalid status');
    });

    it('should return 404 when project not found', async () => {
      mockAuthenticatedWithOrg();
      vi.mocked(getProjectByIdInOrg).mockResolvedValue(null);

      const response = await request(app)
        .patch('/api/projects/non-existent/stories/US-001')
        .send({ status: 'done' });

      expect(response.status).toBe(404);
    });

    it('should return 404 when story not found', async () => {
      mockAuthenticatedWithOrg();
      vi.mocked(getProjectByIdInOrg).mockResolvedValue(mockProject);
      vi.mocked(updateStory).mockResolvedValue(null);

      const response = await request(app)
        .patch('/api/projects/project-uuid/stories/US-999')
        .send({ status: 'done' });

      expect(response.status).toBe(404);
      expect(response.body.message).toContain('US-999');
    });

    it('should update story status to done', async () => {
      mockAuthenticatedWithOrg();
      vi.mocked(getProjectByIdInOrg).mockResolvedValue(mockProject);
      vi.mocked(updateStory).mockResolvedValue({
        ...mockStory,
        status: 'done' as const,
        completedAt: new Date(),
      });

      const response = await request(app)
        .patch('/api/projects/project-uuid/stories/US-001')
        .send({ status: 'done' });

      expect(response.status).toBe(200);
      expect(response.body).toHaveProperty('story');
      expect(response.body.story.status).toBe('done');
      expect(response.body.story.completedAt).toBeTruthy();
      expect(updateStory).toHaveBeenCalledWith(
        'project-uuid',
        'US-001',
        { status: 'done' },
        expect.objectContaining({
          userId: 'user-uuid',
          orgId: 'org-uuid',
        })
      );
    });

    it('should update story status to in_progress', async () => {
      mockAuthenticatedWithOrg();
      vi.mocked(getProjectByIdInOrg).mockResolvedValue(mockProject);
      vi.mocked(updateStory).mockResolvedValue({
        ...mockStory,
        status: 'in_progress' as const,
      });

      const response = await request(app)
        .patch('/api/projects/project-uuid/stories/US-001')
        .send({ status: 'in_progress' });

      expect(response.status).toBe(200);
      expect(response.body.story.status).toBe('in_progress');
    });

    it('should update story status to blocked', async () => {
      mockAuthenticatedWithOrg();
      vi.mocked(getProjectByIdInOrg).mockResolvedValue(mockProject);
      vi.mocked(updateStory).mockResolvedValue({
        ...mockStory,
        status: 'blocked' as const,
      });

      const response = await request(app)
        .patch('/api/projects/project-uuid/stories/US-001')
        .send({ status: 'blocked' });

      expect(response.status).toBe(200);
      expect(response.body.story.status).toBe('blocked');
    });

    it('should update story status to open', async () => {
      mockAuthenticatedWithOrg();
      vi.mocked(getProjectByIdInOrg).mockResolvedValue(mockProject);
      vi.mocked(updateStory).mockResolvedValue({
        ...mockStory,
        status: 'open' as const,
      });

      const response = await request(app)
        .patch('/api/projects/project-uuid/stories/US-001')
        .send({ status: 'open' });

      expect(response.status).toBe(200);
      expect(response.body.story.status).toBe('open');
    });
  });
});
