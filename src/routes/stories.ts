/**
 * Story routes
 * Handles story API endpoints nested under projects
 */

import { Router, Request, Response } from 'express';
import { requireOrgContext, type OrgContextRequest } from '../middleware/orgContext.js';
import { getProjectByIdInOrg } from '../services/projectService.js';
import {
  listStories,
  getStory,
  createStory,
  updateStory,
  isValidStatus,
  type AuditContext,
  type StatusFilter,
  type StoryStatus,
} from '../services/storyService.js';
import { reviewAndImproveStory } from '../services/manualStoryReviewService.js';
import { activateProject } from '../services/orchestratorService.js';

const router = Router({ mergeParams: true });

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
 * Verify project exists and belongs to the org
 */
async function verifyProject(
  projectId: string,
  orgId: string,
  res: Response
): Promise<boolean> {
  const project = await getProjectByIdInOrg(projectId, orgId);
  if (!project) {
    res.status(404).json({
      error: 'NotFound',
      message: 'Project not found',
    });
    return false;
  }
  return true;
}

/**
 * Parse status filter from query parameter
 * Supports single status or comma-separated list
 */
function parseStatusFilter(statusQuery: unknown): StatusFilter | undefined {
  if (!statusQuery) return undefined;

  if (typeof statusQuery === 'string') {
    // Check for comma-separated list
    if (statusQuery.includes(',')) {
      const statuses = statusQuery.split(',').map((s) => s.trim());
      const validStatuses = statuses.filter(isValidStatus);
      return validStatuses.length > 0 ? validStatuses : undefined;
    }

    // Single status
    return isValidStatus(statusQuery) ? statusQuery : undefined;
  }

  return undefined;
}

/**
 * Format story for API response
 */
function formatStory(story: {
  id: string;
  storyId: string;
  title: string;
  description: string | null;
  status: string;
  dependsOn: string[] | null;
  acceptanceCriteria: string[] | null;
  completedAt: Date | null;
  createdAt: Date;
  resolvedDependencies?: { storyId: string; title: string; status: string }[];
  blockedBy?: string[];
}): Record<string, unknown> {
  return {
    id: story.id,
    storyId: story.storyId,
    title: story.title,
    description: story.description,
    status: story.status,
    dependsOn: story.dependsOn,
    acceptanceCriteria: story.acceptanceCriteria,
    completedAt: story.completedAt,
    createdAt: story.createdAt,
    resolvedDependencies: story.resolvedDependencies,
    blockedBy: story.blockedBy,
  };
}

/**
 * GET /api/projects/:projectId/stories
 * List all stories for a project with optional status filtering
 */
async function listStoriesHandler(req: Request, res: Response): Promise<void> {
  try {
    const orgReq = req as OrgContextRequest;
    const { projectId } = req.params;

    if (!projectId) {
      res.status(400).json({
        error: 'ValidationError',
        message: 'Project ID is required',
      });
      return;
    }

    // Verify project exists in org
    const projectExists = await verifyProject(projectId, orgReq.org.id, res);
    if (!projectExists) return;

    // Parse status filter
    const statusFilter = parseStatusFilter(req.query['status']);

    const result = await listStories({
      projectId,
      status: statusFilter,
    });

    res.status(200).json({
      stories: result.stories.map(formatStory),
      total: result.total,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to list stories';
    res.status(500).json({
      error: 'ListFailed',
      message,
    });
  }
}

/**
 * GET /api/projects/:projectId/stories/:storyId
 * Get a single story by ID
 */
async function getStoryHandler(req: Request, res: Response): Promise<void> {
  try {
    const orgReq = req as OrgContextRequest;
    const { projectId, storyId } = req.params;

    if (!projectId) {
      res.status(400).json({
        error: 'ValidationError',
        message: 'Project ID is required',
      });
      return;
    }

    if (!storyId) {
      res.status(400).json({
        error: 'ValidationError',
        message: 'Story ID is required',
      });
      return;
    }

    // Verify project exists in org
    const projectExists = await verifyProject(projectId, orgReq.org.id, res);
    if (!projectExists) return;

    const story = await getStory(projectId, storyId);

    if (!story) {
      res.status(404).json({
        error: 'NotFound',
        message: `Story '${storyId}' not found`,
      });
      return;
    }

    res.status(200).json({
      story: formatStory(story),
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to get story';
    res.status(500).json({
      error: 'GetFailed',
      message,
    });
  }
}

/**
 * POST /api/projects/:projectId/stories
 * Create a new manual story
 */
async function createStoryHandler(req: Request, res: Response): Promise<void> {
  try {
    const orgReq = req as OrgContextRequest;
    const { projectId } = req.params;

    if (!projectId) {
      res.status(400).json({
        error: 'ValidationError',
        message: 'Project ID is required',
      });
      return;
    }

    // Verify project exists in org
    const projectExists = await verifyProject(projectId, orgReq.org.id, res);
    if (!projectExists) return;

    // Validate request body
    const body = req.body as Record<string, unknown>;

    if (!body['title'] || typeof body['title'] !== 'string' || !body['title'].trim()) {
      res.status(400).json({
        error: 'ValidationError',
        message: 'Title is required',
      });
      return;
    }

    const context = buildAuditContext(orgReq);

    // Create the story
    const newStory = await createStory(
      projectId,
      {
        title: body['title'] as string,
        description: typeof body['description'] === 'string' ? body['description'] : null,
        priority: typeof body['priority'] === 'number' ? body['priority'] : undefined,
      },
      context
    );

    if (!newStory) {
      res.status(400).json({
        error: 'CreateFailed',
        message: 'Project has no PRD. Cannot create stories.',
      });
      return;
    }

    // Trigger PM Agent review asynchronously (don't block response)
    reviewAndImproveStory(newStory.id).catch((error) => {
      console.error('[CreateStory] PM Agent review failed:', error);
    });

    // Ensure project orchestration is active so the orchestrator picks up the new story
    activateProject(projectId).catch((error) => {
      console.error('[CreateStory] Failed to activate project orchestration:', error);
    });

    res.status(201).json({
      story: formatStory(newStory),
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to create story';
    res.status(500).json({
      error: 'CreateFailed',
      message,
    });
  }
}

/**
 * PATCH /api/projects/:projectId/stories/:storyId
 * Update a story's status
 */
async function updateStoryHandler(req: Request, res: Response): Promise<void> {
  try {
    const orgReq = req as OrgContextRequest;
    const { projectId, storyId } = req.params;

    if (!projectId) {
      res.status(400).json({
        error: 'ValidationError',
        message: 'Project ID is required',
      });
      return;
    }

    if (!storyId) {
      res.status(400).json({
        error: 'ValidationError',
        message: 'Story ID is required',
      });
      return;
    }

    // Verify project exists in org
    const projectExists = await verifyProject(projectId, orgReq.org.id, res);
    if (!projectExists) return;

    // Validate request body
    const body = req.body as Record<string, unknown>;

    if (body['status'] !== undefined && !isValidStatus(body['status'])) {
      res.status(400).json({
        error: 'ValidationError',
        message: 'Invalid status. Must be one of: open, in_progress, done, blocked',
      });
      return;
    }

    const context = buildAuditContext(orgReq);

    // Build update data - only include status if provided
    const updateData: { status?: StoryStatus } = {};
    if (isValidStatus(body['status'])) {
      updateData.status = body['status'];
    }

    const updatedStory = await updateStory(
      projectId,
      storyId,
      updateData,
      context
    );

    if (!updatedStory) {
      res.status(404).json({
        error: 'NotFound',
        message: `Story '${storyId}' not found`,
      });
      return;
    }

    res.status(200).json({
      story: formatStory(updatedStory),
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to update story';
    res.status(500).json({
      error: 'UpdateFailed',
      message,
    });
  }
}

// Wire up routes with requireOrgContext middleware
// Note: These routes are mounted under /api/projects/:projectId/stories
router.get('/', requireOrgContext, (req: Request, res: Response): void => {
  void listStoriesHandler(req, res);
});

router.get('/:storyId', requireOrgContext, (req: Request, res: Response): void => {
  void getStoryHandler(req, res);
});

router.post('/', requireOrgContext, (req: Request, res: Response): void => {
  void createStoryHandler(req, res);
});

router.patch('/:storyId', requireOrgContext, (req: Request, res: Response): void => {
  void updateStoryHandler(req, res);
});

export { router as storiesRouter };
