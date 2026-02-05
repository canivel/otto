/**
 * PM Questions routes
 * API endpoints for managing PM agent questions to users
 */

import { Router, Request, Response } from 'express';
import { requireOrgContext, type OrgContextRequest } from '../middleware/orgContext.js';
import { getProjectByIdInOrg } from '../services/projectService.js';
import {
  getProjectQuestions,
  getBlockingQuestions,
  answerQuestion,
  skipQuestion,
} from '../services/pmQuestionService.js';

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
 * GET /api/projects/:projectId/questions
 * List questions for a project, optionally filtered by status
 */
async function listQuestionsHandler(req: Request, res: Response): Promise<void> {
  try {
    const orgReq = req as OrgContextRequest;
    const { projectId } = req.params;
    if (!projectId) {
      res.status(400).json({ error: 'BadRequest', message: 'Missing projectId' });
      return;
    }

    if (!(await verifyProject(projectId, orgReq.org.id, res))) return;

    const status = req.query.status as string | undefined;
    const questions = await getProjectQuestions(projectId, status);
    res.json({ questions });
  } catch (error) {
    console.error('[PmQuestions] Error listing questions:', error);
    res.status(500).json({ error: 'InternalError', message: 'Failed to list questions' });
  }
}

/**
 * GET /api/projects/:projectId/questions/blocking
 * Get only blocking unanswered questions
 */
async function blockingQuestionsHandler(req: Request, res: Response): Promise<void> {
  try {
    const orgReq = req as OrgContextRequest;
    const { projectId } = req.params;
    if (!projectId) {
      res.status(400).json({ error: 'BadRequest', message: 'Missing projectId' });
      return;
    }

    if (!(await verifyProject(projectId, orgReq.org.id, res))) return;

    const questions = await getBlockingQuestions(projectId);
    res.json({ questions, hasBlocking: questions.length > 0 });
  } catch (error) {
    console.error('[PmQuestions] Error getting blocking questions:', error);
    res.status(500).json({ error: 'InternalError', message: 'Failed to get blocking questions' });
  }
}

/**
 * POST /api/projects/:projectId/questions/:id/answer
 * Answer a question
 */
async function answerQuestionHandler(req: Request, res: Response): Promise<void> {
  try {
    const orgReq = req as OrgContextRequest;
    const { projectId, id } = req.params;
    if (!projectId || !id) {
      res.status(400).json({ error: 'BadRequest', message: 'Missing projectId or question id' });
      return;
    }

    if (!(await verifyProject(projectId, orgReq.org.id, res))) return;

    const { answer } = req.body;
    if (!answer || typeof answer !== 'string') {
      res.status(400).json({ error: 'BadRequest', message: 'answer is required and must be a string' });
      return;
    }

    const question = await answerQuestion(id, answer);
    res.json({ question });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to answer question';
    console.error('[PmQuestions] Error answering question:', error);
    res.status(400).json({ error: 'BadRequest', message });
  }
}

/**
 * POST /api/projects/:projectId/questions/:id/skip
 * Skip a non-blocking question
 */
async function skipQuestionHandler(req: Request, res: Response): Promise<void> {
  try {
    const orgReq = req as OrgContextRequest;
    const { projectId, id } = req.params;
    if (!projectId || !id) {
      res.status(400).json({ error: 'BadRequest', message: 'Missing projectId or question id' });
      return;
    }

    if (!(await verifyProject(projectId, orgReq.org.id, res))) return;

    const question = await skipQuestion(id);
    res.json({ question });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to skip question';
    console.error('[PmQuestions] Error skipping question:', error);
    res.status(400).json({ error: 'BadRequest', message });
  }
}

// Register routes
router.get('/', requireOrgContext, (req: Request, res: Response): void => {
  void listQuestionsHandler(req, res);
});
router.get('/blocking', requireOrgContext, (req: Request, res: Response): void => {
  void blockingQuestionsHandler(req, res);
});
router.post('/:id/answer', requireOrgContext, (req: Request, res: Response): void => {
  void answerQuestionHandler(req, res);
});
router.post('/:id/skip', requireOrgContext, (req: Request, res: Response): void => {
  void skipQuestionHandler(req, res);
});

export { router as pmQuestionsRouter };
