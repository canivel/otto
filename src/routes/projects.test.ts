/**
 * Tests for projects routes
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
import { projectsRouter } from './projects.js';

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
  listProjects: vi.fn(),
  getProjectByIdInOrg: vi.fn(),
  createProject: vi.fn(),
  updateProject: vi.fn(),
  deleteProject: vi.fn(),
}));

import { getAuth } from '@clerk/express';
import { getUserByClerkId } from '../services/userService.js';
import {
  getOrgByClerkId,
  getMembership,
} from '../services/organizationService.js';
import {
  listProjects,
  getProjectByIdInOrg,
  createProject,
  updateProject,
  deleteProject,
} from '../services/projectService.js';

describe('projects routes', () => {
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
    app.use('/api/projects', projectsRouter);
  });

  describe('GET /api/projects', () => {
    it('should return 401 when not authenticated', async () => {
      mockUnauthenticated();

      const response = await request(app).get('/api/projects');

      expect(response.status).toBe(401);
    });

    it('should return 400 when no org context', async () => {
      mockNoOrgContext();

      const response = await request(app).get('/api/projects');

      expect(response.status).toBe(400);
      expect(response.body).toHaveProperty('error', 'MissingOrgContext');
    });

    it('should list projects with pagination', async () => {
      mockAuthenticatedWithOrg();

      vi.mocked(listProjects).mockResolvedValue({
        projects: [mockProject],
        total: 1,
        limit: 20,
        offset: 0,
      });

      const response = await request(app).get('/api/projects');

      expect(response.status).toBe(200);
      expect(response.body).toHaveProperty('projects');
      expect(response.body.projects).toHaveLength(1);
      expect(response.body.projects[0].name).toBe('Test Project');
      expect(response.body.pagination).toEqual({
        total: 1,
        limit: 20,
        offset: 0,
        hasMore: false,
      });
    });

    it('should respect pagination params', async () => {
      mockAuthenticatedWithOrg();

      vi.mocked(listProjects).mockResolvedValue({
        projects: [mockProject],
        total: 50,
        limit: 10,
        offset: 20,
      });

      const response = await request(app)
        .get('/api/projects')
        .query({ limit: '10', offset: '20' });

      expect(response.status).toBe(200);
      expect(listProjects).toHaveBeenCalledWith({
        orgId: 'org-uuid',
        limit: 10,
        offset: 20,
      });
      expect(response.body.pagination.hasMore).toBe(true);
    });

    it('should clamp limit to 100 max', async () => {
      mockAuthenticatedWithOrg();

      vi.mocked(listProjects).mockResolvedValue({
        projects: [],
        total: 0,
        limit: 100,
        offset: 0,
      });

      await request(app).get('/api/projects').query({ limit: '200' });

      expect(listProjects).toHaveBeenCalledWith({
        orgId: 'org-uuid',
        limit: 100,
        offset: 0,
      });
    });
  });

  describe('POST /api/projects', () => {
    it('should return 401 when not authenticated', async () => {
      mockUnauthenticated();

      const response = await request(app)
        .post('/api/projects')
        .send({ name: 'New Project' });

      expect(response.status).toBe(401);
    });

    it('should return 400 when name is missing', async () => {
      mockAuthenticatedWithOrg();

      const response = await request(app)
        .post('/api/projects')
        .send({});

      expect(response.status).toBe(400);
      expect(response.body).toHaveProperty('error', 'ValidationError');
      expect(response.body.message).toContain('name is required');
    });

    it('should create project successfully', async () => {
      mockAuthenticatedWithOrg();

      const newProject = {
        ...mockProject,
        name: 'New Project',
        slug: 'new-project',
      };

      vi.mocked(createProject).mockResolvedValue(newProject);

      const response = await request(app)
        .post('/api/projects')
        .send({
          name: 'New Project',
          description: 'A new project',
        });

      expect(response.status).toBe(201);
      expect(response.body).toHaveProperty('project');
      expect(response.body.project.name).toBe('New Project');
      expect(createProject).toHaveBeenCalledWith(
        {
          orgId: 'org-uuid',
          name: 'New Project',
          description: 'A new project',
        },
        expect.objectContaining({
          userId: 'user-uuid',
          orgId: 'org-uuid',
        })
      );
    });

    it('should return 409 for duplicate slug', async () => {
      mockAuthenticatedWithOrg();

      const error = new Error("Project with slug 'duplicate' already exists in this organization");
      (error as any).code = 'DUPLICATE_SLUG';
      vi.mocked(createProject).mockRejectedValue(error);

      const response = await request(app)
        .post('/api/projects')
        .send({
          name: 'Duplicate',
          slug: 'duplicate',
        });

      expect(response.status).toBe(409);
      expect(response.body).toHaveProperty('error', 'DuplicateSlug');
    });

    it('should validate defaultAgent', async () => {
      mockAuthenticatedWithOrg();

      const response = await request(app)
        .post('/api/projects')
        .send({
          name: 'Test',
          defaultAgent: 'invalid',
        });

      expect(response.status).toBe(400);
      expect(response.body.message).toContain('defaultAgent');
    });
  });

  describe('GET /api/projects/:id', () => {
    it('should return 401 when not authenticated', async () => {
      mockUnauthenticated();

      const response = await request(app).get('/api/projects/project-uuid');

      expect(response.status).toBe(401);
    });

    it('should return 404 when project not found', async () => {
      mockAuthenticatedWithOrg();

      vi.mocked(getProjectByIdInOrg).mockResolvedValue(null);

      const response = await request(app).get('/api/projects/non-existent');

      expect(response.status).toBe(404);
      expect(response.body).toHaveProperty('error', 'NotFound');
    });

    it('should return project details', async () => {
      mockAuthenticatedWithOrg();

      vi.mocked(getProjectByIdInOrg).mockResolvedValue(mockProject);

      const response = await request(app).get('/api/projects/project-uuid');

      expect(response.status).toBe(200);
      expect(response.body).toHaveProperty('project');
      expect(response.body.project.id).toBe('project-uuid');
      expect(response.body.project.name).toBe('Test Project');
      expect(getProjectByIdInOrg).toHaveBeenCalledWith('project-uuid', 'org-uuid');
    });
  });

  describe('PATCH /api/projects/:id', () => {
    it('should return 401 when not authenticated', async () => {
      mockUnauthenticated();

      const response = await request(app)
        .patch('/api/projects/project-uuid')
        .send({ name: 'Updated' });

      expect(response.status).toBe(401);
    });

    it('should update project successfully', async () => {
      mockAuthenticatedWithOrg();

      const updatedProject = { ...mockProject, name: 'Updated Project' };
      vi.mocked(updateProject).mockResolvedValue(updatedProject);

      const response = await request(app)
        .patch('/api/projects/project-uuid')
        .send({ name: 'Updated Project' });

      expect(response.status).toBe(200);
      expect(response.body.project.name).toBe('Updated Project');
      expect(updateProject).toHaveBeenCalledWith(
        'project-uuid',
        { name: 'Updated Project' },
        expect.objectContaining({
          userId: 'user-uuid',
          orgId: 'org-uuid',
        })
      );
    });

    it('should return 404 when project not found', async () => {
      mockAuthenticatedWithOrg();

      const error = new Error('Project not found');
      (error as any).code = 'NOT_FOUND';
      vi.mocked(updateProject).mockRejectedValue(error);

      const response = await request(app)
        .patch('/api/projects/non-existent')
        .send({ name: 'Updated' });

      expect(response.status).toBe(404);
    });

    it('should return 409 for duplicate slug on update', async () => {
      mockAuthenticatedWithOrg();

      const error = new Error("Project with slug 'duplicate' already exists");
      (error as any).code = 'DUPLICATE_SLUG';
      vi.mocked(updateProject).mockRejectedValue(error);

      const response = await request(app)
        .patch('/api/projects/project-uuid')
        .send({ slug: 'duplicate' });

      expect(response.status).toBe(409);
      expect(response.body).toHaveProperty('error', 'DuplicateSlug');
    });

    it('should validate status field', async () => {
      mockAuthenticatedWithOrg();

      const response = await request(app)
        .patch('/api/projects/project-uuid')
        .send({ status: 'invalid' });

      expect(response.status).toBe(400);
      expect(response.body.message).toContain('status');
    });
  });

  describe('DELETE /api/projects/:id', () => {
    it('should return 401 when not authenticated', async () => {
      mockUnauthenticated();

      const response = await request(app).delete('/api/projects/project-uuid');

      expect(response.status).toBe(401);
    });

    it('should soft delete project successfully', async () => {
      mockAuthenticatedWithOrg();

      vi.mocked(deleteProject).mockResolvedValue(true);

      const response = await request(app).delete('/api/projects/project-uuid');

      expect(response.status).toBe(200);
      expect(response.body).toHaveProperty('success', true);
      expect(deleteProject).toHaveBeenCalledWith(
        'project-uuid',
        expect.objectContaining({
          userId: 'user-uuid',
          orgId: 'org-uuid',
        })
      );
    });

    it('should return 404 when project not found', async () => {
      mockAuthenticatedWithOrg();

      vi.mocked(deleteProject).mockResolvedValue(false);

      const response = await request(app).delete('/api/projects/non-existent');

      expect(response.status).toBe(404);
      expect(response.body).toHaveProperty('error', 'NotFound');
    });
  });
});
