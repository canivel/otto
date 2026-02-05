/**
 * Bug Reports routes
 * API endpoints for submitting and managing bug reports
 */

import { Router, Request, Response } from 'express';
import { requireOrgContext, type OrgContextRequest } from '../middleware/orgContext.js';
import { getProjectByIdInOrg } from '../services/projectService.js';
import {
  submitBug,
  getBugReports,
  getBugReport,
  triageBug,
  createStoryFromBug,
} from '../services/bugTriageService.js';

const router = Router({ mergeParams: true });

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
 * GET /api/projects/:projectId/bugs
 * List bug reports for a project
 */
async function listBugsHandler(req: Request, res: Response): Promise<void> {
  try {
    const orgReq = req as OrgContextRequest;
    const { projectId } = req.params;
    if (!projectId) {
      res.status(400).json({ error: 'BadRequest', message: 'Missing projectId' });
      return;
    }

    if (!(await verifyProject(projectId, orgReq.org.id, res))) return;

    const status = req.query.status as string | undefined;
    const bugs = await getBugReports(projectId, status);
    res.json({ bugs });
  } catch (error) {
    console.error('[BugReports] Error listing bugs:', error);
    res.status(500).json({ error: 'InternalError', message: 'Failed to list bug reports' });
  }
}

/**
 * POST /api/projects/:projectId/bugs
 * Submit a new bug report
 */
async function submitBugHandler(req: Request, res: Response): Promise<void> {
  try {
    const orgReq = req as OrgContextRequest;
    const { projectId } = req.params;
    if (!projectId) {
      res.status(400).json({ error: 'BadRequest', message: 'Missing projectId' });
      return;
    }

    if (!(await verifyProject(projectId, orgReq.org.id, res))) return;

    const { title, description, errorLogs, reproSteps } = req.body;

    if (!title || typeof title !== 'string') {
      res.status(400).json({ error: 'BadRequest', message: 'title is required' });
      return;
    }
    if (!description || typeof description !== 'string') {
      res.status(400).json({ error: 'BadRequest', message: 'description is required' });
      return;
    }

    const bugData: { projectId: string; title: string; description: string; errorLogs?: string; reproSteps?: string } = {
      projectId,
      title,
      description,
    };
    if (typeof errorLogs === 'string' && errorLogs) {
      bugData.errorLogs = errorLogs;
    }
    if (typeof reproSteps === 'string' && reproSteps) {
      bugData.reproSteps = reproSteps;
    }

    const bug = await submitBug(bugData);
    res.status(201).json({ bug });
  } catch (error) {
    console.error('[BugReports] Error submitting bug:', error);
    res.status(500).json({ error: 'InternalError', message: 'Failed to submit bug report' });
  }
}

/**
 * GET /api/projects/:projectId/bugs/:id
 * Get a specific bug report
 */
async function getBugHandler(req: Request, res: Response): Promise<void> {
  try {
    const orgReq = req as OrgContextRequest;
    const { projectId, id } = req.params;
    if (!projectId || !id) {
      res.status(400).json({ error: 'BadRequest', message: 'Missing projectId or bug id' });
      return;
    }

    if (!(await verifyProject(projectId, orgReq.org.id, res))) return;

    const bug = await getBugReport(id);
    if (!bug) {
      res.status(404).json({ error: 'NotFound', message: 'Bug report not found' });
      return;
    }

    res.json({ bug });
  } catch (error) {
    console.error('[BugReports] Error getting bug:', error);
    res.status(500).json({ error: 'InternalError', message: 'Failed to get bug report' });
  }
}

/**
 * POST /api/projects/:projectId/bugs/:id/triage
 * Trigger PM agent triage for a bug
 */
async function triageBugHandler(req: Request, res: Response): Promise<void> {
  try {
    const orgReq = req as OrgContextRequest;
    const { projectId, id } = req.params;
    if (!projectId || !id) {
      res.status(400).json({ error: 'BadRequest', message: 'Missing projectId or bug id' });
      return;
    }

    if (!(await verifyProject(projectId, orgReq.org.id, res))) return;

    const bug = await triageBug(id, orgReq.org.id);
    res.json({ bug });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to triage bug';
    console.error('[BugReports] Error triaging bug:', error);
    res.status(400).json({ error: 'TriageFailed', message });
  }
}

/**
 * POST /api/projects/:projectId/bugs/:id/create-story
 * Create a story from a triaged bug
 */
async function createStoryFromBugHandler(req: Request, res: Response): Promise<void> {
  try {
    const orgReq = req as OrgContextRequest;
    const { projectId, id } = req.params;
    if (!projectId || !id) {
      res.status(400).json({ error: 'BadRequest', message: 'Missing projectId or bug id' });
      return;
    }

    if (!(await verifyProject(projectId, orgReq.org.id, res))) return;

    const result = await createStoryFromBug(id);
    res.status(201).json(result);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to create story from bug';
    console.error('[BugReports] Error creating story from bug:', error);
    res.status(400).json({ error: 'StoryCreationFailed', message });
  }
}

// Register routes
router.get('/', requireOrgContext, (req: Request, res: Response): void => {
  void listBugsHandler(req, res);
});
router.post('/', requireOrgContext, (req: Request, res: Response): void => {
  void submitBugHandler(req, res);
});
router.get('/:id', requireOrgContext, (req: Request, res: Response): void => {
  void getBugHandler(req, res);
});
router.post('/:id/triage', requireOrgContext, (req: Request, res: Response): void => {
  void triageBugHandler(req, res);
});
router.post('/:id/create-story', requireOrgContext, (req: Request, res: Response): void => {
  void createStoryFromBugHandler(req, res);
});

export { router as bugReportsRouter };
