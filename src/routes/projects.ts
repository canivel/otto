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
  hardDeleteProject,
  type CreateProjectData,
  type UpdateProjectData,
  type AuditContext,
} from '../services/projectService.js';
import {
  generatePrd,
  isLlmConfigured,
  isLlmConfiguredSync,
  type GeneratePrdOptions,
} from '../services/llmService.js';
import {
  startGeneration,
  addLog,
  completeGeneration,
  failGeneration,
  getLogsSince,
} from '../services/prdGenerationLogService.js';
import {
  createOrUpdatePrd,
  listProjectPrds,
  getStoriesByPrdId,
  type PrdContent,
  type AuditContext as PrdAuditContext,
} from '../services/prdService.js';
import logger from '../utils/logger.js';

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
 * Auto-generate PRD for a newly created project
 * This runs asynchronously and doesn't block project creation
 */
async function autoGeneratePrd(
  projectId: string,
  projectName: string,
  description: string | undefined,
  githubRepoUrl: string | undefined,
  auditContext: PrdAuditContext
): Promise<void> {
  // Start tracking the generation
  startGeneration(projectId);

  const llmAvailable = await isLlmConfigured();
  if (!llmAvailable) {
    logger.warn('Skipping auto PRD generation - Claude CLI not available', {
      projectId,
      projectName,
    });
    failGeneration(projectId, 'Claude CLI not available');
    return;
  }

  try {
    logger.info('Starting auto PRD generation', { projectId, projectName });

    const prdOptions: GeneratePrdOptions = {
      projectName,
      projectId,
      orgId: auditContext.orgId,
      // Logging callback that stores logs for the frontend
      onLog: (message, type) => {
        addLog(projectId, message, type);
      },
    };
    if (description) prdOptions.userDescription = description;
    if (githubRepoUrl) prdOptions.repoUrl = githubRepoUrl;

    // Generate PRD using Claude
    const generatedPrd = await generatePrd(prdOptions);

    // Save PRD to database
    addLog(projectId, 'Saving PRD to database...', 'progress');
    const prdContent: PrdContent = {
      version: generatedPrd.version,
      project: generatedPrd.project,
      overview: generatedPrd.overview,
      goals: generatedPrd.goals,
      nonGoals: generatedPrd.nonGoals,
      successMetrics: generatedPrd.successMetrics,
      openQuestions: generatedPrd.openQuestions,
      stack: generatedPrd.stack,
      rules: generatedPrd.rules,
      qualityGates: generatedPrd.qualityGates,
      stories: generatedPrd.stories,
    };
    // Add optional fields only if present
    if (generatedPrd.routes) prdContent.routes = generatedPrd.routes;
    if (generatedPrd.uiNotes) prdContent.uiNotes = generatedPrd.uiNotes;
    if (generatedPrd.dataModel) prdContent.dataModel = generatedPrd.dataModel;

    await createOrUpdatePrd(projectId, prdContent, auditContext);

    // Mark generation as complete
    completeGeneration(projectId, generatedPrd.stories.length);

    logger.info('Auto PRD generation completed', {
      projectId,
      projectName,
      storiesCount: generatedPrd.stories.length,
    });
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : 'Unknown error';
    failGeneration(projectId, errorMessage);
    logger.error('Auto PRD generation failed', {
      projectId,
      projectName,
      error: errorMessage,
    });
    // Don't throw - this is a background operation
  }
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

    // Trigger auto PRD generation in the background (fire and forget)
    // This doesn't block the project creation response
    const prdAuditContext: PrdAuditContext = {
      userId: context.userId,
      orgId: context.orgId,
    };
    if (context.ipAddress) prdAuditContext.ipAddress = context.ipAddress;

    void autoGeneratePrd(
      project.id,
      project.name,
      project.description ?? undefined,
      project.githubRepoUrl ?? undefined,
      prdAuditContext
    );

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
        prdGenerating: isLlmConfiguredSync(), // Let the client know PRD is being generated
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

    // Fetch all PRDs for this project with their stories
    const projectPrds = await listProjectPrds(project.id);
    const prdsWithStories = await Promise.all(
      projectPrds.map(async (prd) => {
        const prdStories = await getStoriesByPrdId(prd.id);
        return {
          id: prd.id,
          name: prd.name,
          version: prd.version,
          content: prd.content,
          isMiniPrd: prd.isMiniPrd,
          featureRequestId: prd.featureRequestId,
          createdAt: prd.createdAt,
          updatedAt: prd.updatedAt,
          stories: prdStories.map((s) => ({
            id: s.id,
            storyId: s.storyId,
            title: s.title,
            description: s.description,
            status: s.status,
            dependsOn: s.dependsOn,
            acceptanceCriteria: s.acceptanceCriteria,
            completedAt: s.completedAt,
            createdAt: s.createdAt,
          })),
        };
      })
    );

    // Compute story counts across all PRDs
    const allStories = prdsWithStories.flatMap((p) => p.stories);
    const storyCount = allStories.length;
    const doneCount = allStories.filter((s) => s.status === 'done').length;
    const inProgressCount = allStories.filter((s) => s.status === 'in_progress').length;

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
        prds: prdsWithStories,
        storyCount,
        doneCount,
        inProgressCount,
        isRunning: inProgressCount > 0,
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
    const deleted = await hardDeleteProject(id, context);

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

/**
 * GET /api/projects/:id/generation-logs
 * Get PRD generation logs for a project
 * Query params: since (ISO timestamp, optional)
 */
async function getGenerationLogsHandler(req: Request, res: Response): Promise<void> {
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

    // Verify project exists and belongs to org
    const project = await getProjectByIdInOrg(id, org.id);
    if (!project) {
      res.status(404).json({
        error: 'NotFound',
        message: 'Project not found',
      });
      return;
    }

    // Get logs since timestamp if provided
    const sinceParam = req.query['since'] as string | undefined;
    const since = sinceParam ? new Date(sinceParam) : undefined;

    const result = getLogsSince(id, since);

    if (!result) {
      // No generation in progress or recorded
      res.status(200).json({
        status: 'none',
        logs: [],
      });
      return;
    }

    res.status(200).json({
      status: result.status,
      logs: result.logs.map((log) => ({
        timestamp: log.timestamp.toISOString(),
        message: log.message,
        type: log.type,
      })),
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to get generation logs';
    res.status(500).json({
      error: 'GetLogsFailed',
      message,
    });
  }
}

router.get('/:id/generation-logs', requireOrgContext, (req: Request, res: Response): void => {
  void getGenerationLogsHandler(req, res);
});

/**
 * POST /api/projects/:id/generate-prd
 * Trigger PRD generation for an existing project
 */
async function generatePrdHandler(req: Request, res: Response): Promise<void> {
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

    // Verify project exists and belongs to org
    const project = await getProjectByIdInOrg(id, org.id);
    if (!project) {
      res.status(404).json({
        error: 'NotFound',
        message: 'Project not found',
      });
      return;
    }

    // Check if LLM is configured
    const llmAvailable = await isLlmConfigured();
    if (!llmAvailable) {
      res.status(503).json({
        error: 'ServiceUnavailable',
        message: 'Claude CLI is not available. Please install @anthropic-ai/claude-code and authenticate.',
      });
      return;
    }

    // Build audit context for PRD creation
    const context = buildAuditContext(orgReq);
    const prdAuditContext: PrdAuditContext = {
      userId: context.userId,
      orgId: context.orgId,
    };
    if (context.ipAddress) prdAuditContext.ipAddress = context.ipAddress;

    // Trigger PRD generation in the background
    void autoGeneratePrd(
      project.id,
      project.name,
      project.description ?? undefined,
      project.githubRepoUrl ?? undefined,
      prdAuditContext
    );

    // Return immediately - client will poll for status
    res.status(202).json({
      message: 'PRD generation started',
      projectId: project.id,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to start PRD generation';
    res.status(500).json({
      error: 'GenerationFailed',
      message,
    });
  }
}

router.post('/:id/generate-prd', requireOrgContext, (req: Request, res: Response): void => {
  void generatePrdHandler(req, res);
});

export { router as projectsRouter };
