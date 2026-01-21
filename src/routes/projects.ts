/**
 * Projects routes
 * Handles project CRUD API endpoints
 */

import { Router, Request, Response } from 'express';
import { requireOrgContext, type OrgContextRequest } from '../middleware/orgContext.js';
import {
  listProjects,
  getProjectByIdInOrg,
  createProject,
  updateProject,
  deleteProject,
  type CreateProjectData,
  type UpdateProjectData,
  type AuditContext,
} from '../services/projectService.js';

const router = Router();

/**
 * Get client IP address from request
 */
function getClientIp(req: Request): string | undefined {
  const forwarded = req.headers['x-forwarded-for'];
  if (typeof forwarded === 'string') {
    return forwarded.split(',')[0]?.trim();
  }
  return req.socket.remoteAddress;
}

/**
 * Build audit context from org context request
 */
function buildAuditContext(req: OrgContextRequest): AuditContext {
  const context: AuditContext = {
    userId: req.user.id,
    orgId: req.org.id,
  };
  const ipAddress = getClientIp(req);
  if (ipAddress) {
    context.ipAddress = ipAddress;
  }
  return context;
}

/**
 * GET /api/projects
 * List projects in the organization with pagination
 * Query params: limit (default 20), offset (default 0)
 */
async function listProjectsHandler(req: Request, res: Response): Promise<void> {
  try {
    const orgReq = req as OrgContextRequest;
    const { org } = orgReq;

    // Parse pagination params
    const limit = Math.min(Math.max(parseInt(req.query['limit'] as string) || 20, 1), 100);
    const offset = Math.max(parseInt(req.query['offset'] as string) || 0, 0);

    const result = await listProjects({
      orgId: org.id,
      limit,
      offset,
    });

    res.status(200).json({
      projects: result.projects.map((p) => ({
        id: p.id,
        name: p.name,
        slug: p.slug,
        description: p.description,
        githubRepoUrl: p.githubRepoUrl,
        defaultBranch: p.defaultBranch,
        defaultAgent: p.defaultAgent,
        status: p.status,
        createdAt: p.createdAt,
        updatedAt: p.updatedAt,
      })),
      pagination: {
        total: result.total,
        limit: result.limit,
        offset: result.offset,
        hasMore: result.offset + result.projects.length < result.total,
      },
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to list projects';
    res.status(500).json({
      error: 'ListFailed',
      message,
    });
  }
}

/**
 * POST /api/projects
 * Create a new project
 * Body: { name, slug?, description?, githubRepoUrl?, defaultBranch?, defaultAgent? }
 */
async function createProjectHandler(req: Request, res: Response): Promise<void> {
  try {
    const orgReq = req as OrgContextRequest;
    const { org } = orgReq;

    // Validate required fields
    const { name, slug, description, githubRepoUrl, githubInstallationId, defaultBranch, defaultAgent } = req.body as {
      name?: string;
      slug?: string;
      description?: string;
      githubRepoUrl?: string;
      githubInstallationId?: string;
      defaultBranch?: string;
      defaultAgent?: 'claude' | 'openai';
    };

    if (!name || typeof name !== 'string' || name.trim() === '') {
      res.status(400).json({
        error: 'ValidationError',
        message: 'Project name is required',
      });
      return;
    }

    // Validate defaultAgent if provided
    if (defaultAgent && !['claude', 'openai'].includes(defaultAgent)) {
      res.status(400).json({
        error: 'ValidationError',
        message: 'defaultAgent must be either "claude" or "openai"',
      });
      return;
    }

    const projectData: CreateProjectData = {
      orgId: org.id,
      name: name.trim(),
    };
    if (slug) projectData.slug = slug.trim();
    if (description) projectData.description = description.trim();
    if (githubRepoUrl) projectData.githubRepoUrl = githubRepoUrl.trim();
    if (githubInstallationId) projectData.githubInstallationId = githubInstallationId.trim();
    if (defaultBranch) projectData.defaultBranch = defaultBranch.trim();
    if (defaultAgent) projectData.defaultAgent = defaultAgent;

    const context = buildAuditContext(orgReq);
    const project = await createProject(projectData, context);

    res.status(201).json({
      project: {
        id: project.id,
        name: project.name,
        slug: project.slug,
        description: project.description,
        githubRepoUrl: project.githubRepoUrl,
        defaultBranch: project.defaultBranch,
        defaultAgent: project.defaultAgent,
        status: project.status,
        createdAt: project.createdAt,
        updatedAt: project.updatedAt,
      },
    });
  } catch (error) {
    if (error instanceof Error) {
      const errorWithCode = error as Error & { code?: string };
      if (errorWithCode.code === 'DUPLICATE_SLUG') {
        res.status(409).json({
          error: 'DuplicateSlug',
          message: error.message,
        });
        return;
      }
    }

    const message = error instanceof Error ? error.message : 'Failed to create project';
    res.status(500).json({
      error: 'CreateFailed',
      message,
    });
  }
}

/**
 * GET /api/projects/:id
 * Get project details by ID
 */
async function getProjectHandler(req: Request, res: Response): Promise<void> {
  try {
    const orgReq = req as OrgContextRequest;
    const { org } = orgReq;
    const { id } = req.params;

    if (!id) {
      res.status(400).json({
        error: 'ValidationError',
        message: 'Project ID is required',
      });
      return;
    }

    const project = await getProjectByIdInOrg(id, org.id);

    if (!project) {
      res.status(404).json({
        error: 'NotFound',
        message: 'Project not found',
      });
      return;
    }

    res.status(200).json({
      project: {
        id: project.id,
        name: project.name,
        slug: project.slug,
        description: project.description,
        githubRepoUrl: project.githubRepoUrl,
        githubInstallationId: project.githubInstallationId,
        defaultBranch: project.defaultBranch,
        defaultAgent: project.defaultAgent,
        status: project.status,
        createdAt: project.createdAt,
        updatedAt: project.updatedAt,
      },
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to get project';
    res.status(500).json({
      error: 'GetFailed',
      message,
    });
  }
}

/**
 * PATCH /api/projects/:id
 * Update project
 * Body: { name?, slug?, description?, githubRepoUrl?, defaultBranch?, defaultAgent?, status? }
 */
async function updateProjectHandler(req: Request, res: Response): Promise<void> {
  try {
    const orgReq = req as OrgContextRequest;
    const { id } = req.params;

    if (!id) {
      res.status(400).json({
        error: 'ValidationError',
        message: 'Project ID is required',
      });
      return;
    }

    const { name, slug, description, githubRepoUrl, githubInstallationId, defaultBranch, defaultAgent, status } = req.body as {
      name?: string;
      slug?: string;
      description?: string;
      githubRepoUrl?: string;
      githubInstallationId?: string;
      defaultBranch?: string;
      defaultAgent?: 'claude' | 'openai';
      status?: 'active' | 'archived' | 'paused';
    };

    // Validate defaultAgent if provided
    if (defaultAgent !== undefined && !['claude', 'openai'].includes(defaultAgent)) {
      res.status(400).json({
        error: 'ValidationError',
        message: 'defaultAgent must be either "claude" or "openai"',
      });
      return;
    }

    // Validate status if provided
    if (status !== undefined && !['active', 'archived', 'paused'].includes(status)) {
      res.status(400).json({
        error: 'ValidationError',
        message: 'status must be one of: active, archived, paused',
      });
      return;
    }

    const updateData: UpdateProjectData = {};
    if (name !== undefined) updateData.name = name.trim();
    if (slug !== undefined) updateData.slug = slug.trim();
    if (description !== undefined) updateData.description = description.trim();
    if (githubRepoUrl !== undefined) updateData.githubRepoUrl = githubRepoUrl.trim();
    if (githubInstallationId !== undefined) updateData.githubInstallationId = githubInstallationId.trim();
    if (defaultBranch !== undefined) updateData.defaultBranch = defaultBranch.trim();
    if (defaultAgent !== undefined) updateData.defaultAgent = defaultAgent;
    if (status !== undefined) updateData.status = status;

    const context = buildAuditContext(orgReq);
    const project = await updateProject(id, updateData, context);

    res.status(200).json({
      project: {
        id: project.id,
        name: project.name,
        slug: project.slug,
        description: project.description,
        githubRepoUrl: project.githubRepoUrl,
        githubInstallationId: project.githubInstallationId,
        defaultBranch: project.defaultBranch,
        defaultAgent: project.defaultAgent,
        status: project.status,
        createdAt: project.createdAt,
        updatedAt: project.updatedAt,
      },
    });
  } catch (error) {
    if (error instanceof Error) {
      const errorWithCode = error as Error & { code?: string };
      if (errorWithCode.code === 'DUPLICATE_SLUG') {
        res.status(409).json({
          error: 'DuplicateSlug',
          message: error.message,
        });
        return;
      }
      if (errorWithCode.code === 'NOT_FOUND') {
        res.status(404).json({
          error: 'NotFound',
          message: 'Project not found',
        });
        return;
      }
    }

    const message = error instanceof Error ? error.message : 'Failed to update project';
    res.status(500).json({
      error: 'UpdateFailed',
      message,
    });
  }
}

/**
 * DELETE /api/projects/:id
 * Soft delete project (sets status to archived)
 */
async function deleteProjectHandler(req: Request, res: Response): Promise<void> {
  try {
    const orgReq = req as OrgContextRequest;
    const { id } = req.params;

    if (!id) {
      res.status(400).json({
        error: 'ValidationError',
        message: 'Project ID is required',
      });
      return;
    }

    const context = buildAuditContext(orgReq);
    const deleted = await deleteProject(id, context);

    if (!deleted) {
      res.status(404).json({
        error: 'NotFound',
        message: 'Project not found',
      });
      return;
    }

    res.status(200).json({
      success: true,
      message: 'Project deleted successfully',
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to delete project';
    res.status(500).json({
      error: 'DeleteFailed',
      message,
    });
  }
}

// Wire up routes with requireOrgContext middleware
router.get('/', requireOrgContext, (req: Request, res: Response): void => {
  void listProjectsHandler(req, res);
});

router.post('/', requireOrgContext, (req: Request, res: Response): void => {
  void createProjectHandler(req, res);
});

router.get('/:id', requireOrgContext, (req: Request, res: Response): void => {
  void getProjectHandler(req, res);
});

router.patch('/:id', requireOrgContext, (req: Request, res: Response): void => {
  void updateProjectHandler(req, res);
});

router.delete('/:id', requireOrgContext, (req: Request, res: Response): void => {
  void deleteProjectHandler(req, res);
});

export { router as projectsRouter };
