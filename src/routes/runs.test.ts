/**
 * Tests for Run routes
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
import { runsRouter } from './runs.js';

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

// Mock run service
vi.mock('../services/runService.js', () => ({
  listRuns: vi.fn(),
  getRunByIdInProject: vi.fn(),
  createRun: vi.fn(),
  isValidAgent: vi.fn((agent) => ['claude', 'openai'].includes(agent as string)),
  isValidRunStatus: vi.fn((status) =>
    ['pending', 'running', 'success', 'failed', 'cancelled'].includes(status as string)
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
  listRuns,
  getRunByIdInProject,
  createRun,
} from '../services/runService.js';

describe('Run routes', () => {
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

  const mockRun = {
    id: 'run-uuid',
    projectId: 'project-uuid',
    storyId: 'story-uuid',
    status: 'pending' as const,
    agent: 'claude',
    agentId: null,
    startedAt: null,
    completedAt: null,
    durationMs: null,
    tokensUsed: null,
    cost: null,
    commitSha: null,
    errorMessage: null,
    metadata: {},
    createdAt: new Date(),
    // Health monitoring fields
    lastHeartbeatAt: null,
    lastLogAt: null,
    recoveryAttempts: 0,
    podName: null,
    podNamespace: null,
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
    app.use('/api/projects/:projectId/runs', runsRouter);
  });

  describe('GET /api/projects/:projectId/runs', () => {
    it('should return 401 when not authenticated', async () => {
      mockUnauthenticated();

      const response = await request(app).get('/api/projects/project-uuid/runs');

      expect(response.status).toBe(401);
    });

    it('should return 400 when no org context', async () => {
      mockNoOrgContext();

      const response = await request(app).get('/api/projects/project-uuid/runs');

      expect(response.status).toBe(400);
      expect(response.body).toHaveProperty('error', 'MissingOrgContext');
    });

    it('should return 404 when project not found', async () => {
      mockAuthenticatedWithOrg();
      vi.mocked(getProjectByIdInOrg).mockResolvedValue(null);

      const response = await request(app).get('/api/projects/non-existent/runs');

      expect(response.status).toBe(404);
      expect(response.body).toHaveProperty('error', 'NotFound');
      expect(response.body.message).toContain('Project');
    });

    it('should return empty list when no runs', async () => {
      mockAuthenticatedWithOrg();
      vi.mocked(getProjectByIdInOrg).mockResolvedValue(mockProject);
      vi.mocked(listRuns).mockResolvedValue({
        runs: [],
        total: 0,
        limit: 20,
        offset: 0,
      });

      const response = await request(app).get('/api/projects/project-uuid/runs');

      expect(response.status).toBe(200);
      expect(response.body).toHaveProperty('runs');
      expect(response.body.runs).toHaveLength(0);
      expect(response.body.pagination.total).toBe(0);
    });

    it('should return paginated runs', async () => {
      mockAuthenticatedWithOrg();
      vi.mocked(getProjectByIdInOrg).mockResolvedValue(mockProject);
      vi.mocked(listRuns).mockResolvedValue({
        runs: [mockRun],
        total: 1,
        limit: 20,
        offset: 0,
      });

      const response = await request(app).get('/api/projects/project-uuid/runs');

      expect(response.status).toBe(200);
      expect(response.body.runs).toHaveLength(1);
      expect(response.body.runs[0].id).toBe('run-uuid');
      expect(response.body.runs[0].status).toBe('pending');
      expect(response.body.runs[0].agent).toBe('claude');
      expect(response.body.pagination.hasMore).toBe(false);
      expect(listRuns).toHaveBeenCalledWith({
        projectId: 'project-uuid',
        limit: 20,
        offset: 0,
        status: undefined,
      });
    });

    it('should filter by status', async () => {
      mockAuthenticatedWithOrg();
      vi.mocked(getProjectByIdInOrg).mockResolvedValue(mockProject);
      vi.mocked(listRuns).mockResolvedValue({
        runs: [mockRun],
        total: 1,
        limit: 20,
        offset: 0,
      });

      const response = await request(app).get(
        '/api/projects/project-uuid/runs?status=pending'
      );

      expect(response.status).toBe(200);
      expect(listRuns).toHaveBeenCalledWith({
        projectId: 'project-uuid',
        limit: 20,
        offset: 0,
        status: 'pending',
      });
    });

    it('should return 400 for invalid status filter', async () => {
      mockAuthenticatedWithOrg();
      vi.mocked(getProjectByIdInOrg).mockResolvedValue(mockProject);

      const response = await request(app).get(
        '/api/projects/project-uuid/runs?status=invalid'
      );

      expect(response.status).toBe(400);
      expect(response.body).toHaveProperty('error', 'ValidationError');
      expect(response.body.message).toContain('Invalid status');
    });

    it('should handle pagination parameters', async () => {
      mockAuthenticatedWithOrg();
      vi.mocked(getProjectByIdInOrg).mockResolvedValue(mockProject);
      vi.mocked(listRuns).mockResolvedValue({
        runs: [mockRun],
        total: 50,
        limit: 10,
        offset: 20,
      });

      const response = await request(app).get(
        '/api/projects/project-uuid/runs?limit=10&offset=20'
      );

      expect(response.status).toBe(200);
      expect(response.body.pagination.limit).toBe(10);
      expect(response.body.pagination.offset).toBe(20);
      expect(response.body.pagination.hasMore).toBe(true);
      expect(listRuns).toHaveBeenCalledWith({
        projectId: 'project-uuid',
        limit: 10,
        offset: 20,
        status: undefined,
      });
    });
  });

  describe('POST /api/projects/:projectId/runs', () => {
    it('should return 401 when not authenticated', async () => {
      mockUnauthenticated();

      const response = await request(app)
        .post('/api/projects/project-uuid/runs')
        .send({});

      expect(response.status).toBe(401);
    });

    it('should return 404 when project not found', async () => {
      mockAuthenticatedWithOrg();
      vi.mocked(getProjectByIdInOrg).mockResolvedValue(null);

      const response = await request(app)
        .post('/api/projects/non-existent/runs')
        .send({});

      expect(response.status).toBe(404);
    });

    it('should create run with auto-selected story', async () => {
      mockAuthenticatedWithOrg();
      vi.mocked(getProjectByIdInOrg).mockResolvedValue(mockProject);
      vi.mocked(createRun).mockResolvedValue(mockRun);

      const response = await request(app)
        .post('/api/projects/project-uuid/runs')
        .send({});

      expect(response.status).toBe(201);
      expect(response.body).toHaveProperty('run');
      expect(response.body.run.id).toBe('run-uuid');
      expect(response.body.run.status).toBe('pending');
      expect(createRun).toHaveBeenCalledWith(
        { projectId: 'project-uuid' },
        'claude',
        expect.objectContaining({
          userId: 'user-uuid',
          orgId: 'org-uuid',
        })
      );
    });

    it('should create run with specified storyId', async () => {
      mockAuthenticatedWithOrg();
      vi.mocked(getProjectByIdInOrg).mockResolvedValue(mockProject);
      vi.mocked(createRun).mockResolvedValue(mockRun);

      const response = await request(app)
        .post('/api/projects/project-uuid/runs')
        .send({ storyId: 'specific-story-uuid' });

      expect(response.status).toBe(201);
      expect(createRun).toHaveBeenCalledWith(
        { projectId: 'project-uuid', storyId: 'specific-story-uuid' },
        'claude',
        expect.any(Object)
      );
    });

    it('should create run with specified agent', async () => {
      mockAuthenticatedWithOrg();
      vi.mocked(getProjectByIdInOrg).mockResolvedValue(mockProject);
      vi.mocked(createRun).mockResolvedValue({
        ...mockRun,
        agent: 'openai',
      });

      const response = await request(app)
        .post('/api/projects/project-uuid/runs')
        .send({ agent: 'openai' });

      expect(response.status).toBe(201);
      expect(createRun).toHaveBeenCalledWith(
        { projectId: 'project-uuid', agent: 'openai' },
        'claude',
        expect.any(Object)
      );
    });

    it('should return 400 for invalid agent', async () => {
      mockAuthenticatedWithOrg();
      vi.mocked(getProjectByIdInOrg).mockResolvedValue(mockProject);

      const response = await request(app)
        .post('/api/projects/project-uuid/runs')
        .send({ agent: 'invalid-agent' });

      expect(response.status).toBe(400);
      expect(response.body).toHaveProperty('error', 'ValidationError');
      expect(response.body.message).toContain('agent');
    });

    it('should return 400 when no open stories available', async () => {
      mockAuthenticatedWithOrg();
      vi.mocked(getProjectByIdInOrg).mockResolvedValue(mockProject);
      const error = new Error('No open stories available for this project');
      (error as Error & { code: string }).code = 'NO_OPEN_STORIES';
      vi.mocked(createRun).mockRejectedValue(error);

      const response = await request(app)
        .post('/api/projects/project-uuid/runs')
        .send({});

      expect(response.status).toBe(400);
      expect(response.body).toHaveProperty('error', 'NoOpenStories');
    });

    it('should return 404 when specified story not found', async () => {
      mockAuthenticatedWithOrg();
      vi.mocked(getProjectByIdInOrg).mockResolvedValue(mockProject);
      const error = new Error('Story not found in project');
      (error as Error & { code: string }).code = 'STORY_NOT_FOUND';
      vi.mocked(createRun).mockRejectedValue(error);

      const response = await request(app)
        .post('/api/projects/project-uuid/runs')
        .send({ storyId: 'non-existent-story' });

      expect(response.status).toBe(404);
      expect(response.body).toHaveProperty('error', 'StoryNotFound');
    });

    it('should use project defaultAgent when agent not specified', async () => {
      mockAuthenticatedWithOrg();
      const projectWithOpenAI = { ...mockProject, defaultAgent: 'openai' as const };
      vi.mocked(getProjectByIdInOrg).mockResolvedValue(projectWithOpenAI);
      vi.mocked(createRun).mockResolvedValue({
        ...mockRun,
        agent: 'openai',
      });

      const response = await request(app)
        .post('/api/projects/project-uuid/runs')
        .send({});

      expect(response.status).toBe(201);
      expect(createRun).toHaveBeenCalledWith(
        { projectId: 'project-uuid' },
        'openai',
        expect.any(Object)
      );
    });
  });

  describe('GET /api/projects/:projectId/runs/:runId', () => {
    it('should return 401 when not authenticated', async () => {
      mockUnauthenticated();

      const response = await request(app).get(
        '/api/projects/project-uuid/runs/run-uuid'
      );

      expect(response.status).toBe(401);
    });

    it('should return 404 when project not found', async () => {
      mockAuthenticatedWithOrg();
      vi.mocked(getProjectByIdInOrg).mockResolvedValue(null);

      const response = await request(app).get(
        '/api/projects/non-existent/runs/run-uuid'
      );

      expect(response.status).toBe(404);
      expect(response.body.message).toContain('Project');
    });

    it('should return 404 when run not found', async () => {
      mockAuthenticatedWithOrg();
      vi.mocked(getProjectByIdInOrg).mockResolvedValue(mockProject);
      vi.mocked(getRunByIdInProject).mockResolvedValue(null);

      const response = await request(app).get(
        '/api/projects/project-uuid/runs/non-existent-run'
      );

      expect(response.status).toBe(404);
      expect(response.body).toHaveProperty('error', 'NotFound');
      expect(response.body.message).toContain('Run');
    });

    it('should return run details', async () => {
      mockAuthenticatedWithOrg();
      vi.mocked(getProjectByIdInOrg).mockResolvedValue(mockProject);
      vi.mocked(getRunByIdInProject).mockResolvedValue(mockRun);

      const response = await request(app).get(
        '/api/projects/project-uuid/runs/run-uuid'
      );

      expect(response.status).toBe(200);
      expect(response.body).toHaveProperty('run');
      expect(response.body.run.id).toBe('run-uuid');
      expect(response.body.run.projectId).toBe('project-uuid');
      expect(response.body.run.storyId).toBe('story-uuid');
      expect(response.body.run.status).toBe('pending');
      expect(response.body.run.agent).toBe('claude');
      expect(getRunByIdInProject).toHaveBeenCalledWith('run-uuid', 'project-uuid');
    });

    it('should return completed run with all details', async () => {
      mockAuthenticatedWithOrg();
      vi.mocked(getProjectByIdInOrg).mockResolvedValue(mockProject);
      const completedRun = {
        ...mockRun,
        status: 'success' as const,
        startedAt: new Date('2026-01-21T10:00:00Z'),
        completedAt: new Date('2026-01-21T10:05:00Z'),
        durationMs: 300000,
        tokensUsed: 5000,
        cost: '0.0150',
        commitSha: 'abc123def456',
      };
      vi.mocked(getRunByIdInProject).mockResolvedValue(completedRun);

      const response = await request(app).get(
        '/api/projects/project-uuid/runs/run-uuid'
      );

      expect(response.status).toBe(200);
      expect(response.body.run.status).toBe('success');
      expect(response.body.run.durationMs).toBe(300000);
      expect(response.body.run.tokensUsed).toBe(5000);
      expect(response.body.run.cost).toBe('0.0150');
      expect(response.body.run.commitSha).toBe('abc123def456');
    });

    it('should return failed run with error message', async () => {
      mockAuthenticatedWithOrg();
      vi.mocked(getProjectByIdInOrg).mockResolvedValue(mockProject);
      const failedRun = {
        ...mockRun,
        status: 'failed' as const,
        errorMessage: 'Build failed with exit code 1',
      };
      vi.mocked(getRunByIdInProject).mockResolvedValue(failedRun);

      const response = await request(app).get(
        '/api/projects/project-uuid/runs/run-uuid'
      );

      expect(response.status).toBe(200);
      expect(response.body.run.status).toBe('failed');
      expect(response.body.run.errorMessage).toBe('Build failed with exit code 1');
    });
  });
});
