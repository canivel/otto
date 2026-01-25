/**
 * Evaluations routes
 * Handles agent evaluation API endpoints
 */

import { Router, Request, Response } from 'express';
import { requireOrgContext, type OrgContextRequest } from '../middleware/orgContext.js';
import {
  listEvaluations,
  getEvaluationByRunId,
  getEvaluationWithDetails,
  getProjectHealthMetrics,
  type EvaluationOutcome,
} from '../services/agentEvaluationService.js';
import { getProjectByIdInOrg } from '../services/projectService.js';
import { getRunById } from '../services/runService.js';
import { getProjectPmAgent } from '../services/projectAgentService.js';

const router = Router({ mergeParams: true });

/**
 * GET /api/projects/:projectId/evaluations
 * List all evaluations for a project
 * Query params: outcome, limit, offset
 */
async function listProjectEvaluationsHandler(req: Request, res: Response): Promise<void> {
  try {
    const orgReq = req as OrgContextRequest;
    const { projectId } = req.params;
    const { outcome, limit, offset } = req.query;

    // Verify project exists and belongs to org
    const project = await getProjectByIdInOrg(projectId!, orgReq.org.id);
    if (!project) {
      res.status(404).json({ error: 'NotFound', message: 'Project not found' });
      return;
    }

    // Parse outcome if provided
    let outcomeValue: EvaluationOutcome | undefined;
    if (outcome && ['approved', 'needs_revision', 'rejected', 'blocked'].includes(outcome as string)) {
      outcomeValue = outcome as EvaluationOutcome;
    }

    const result = await listEvaluations({
      projectId: projectId!,
      outcome: outcomeValue,
      limit: limit ? parseInt(limit as string, 10) : undefined,
      offset: offset ? parseInt(offset as string, 10) : undefined,
    });

    res.status(200).json({
      evaluations: result.evaluations.map((e) => ({
        id: e.id,
        evaluatorAgentId: e.evaluatorAgentId,
        runId: e.runId,
        storyId: e.storyId,
        outcome: e.outcome,
        overallScore: e.overallScore,
        scores: e.scores,
        summary: e.summary,
        strengths: e.strengths,
        improvements: e.improvements,
        recommendations: e.recommendations,
        triggeredRerun: e.triggeredRerun,
        rerunId: e.rerunId,
        createdAt: e.createdAt,
      })),
      pagination: {
        total: result.total,
        limit: result.limit,
        offset: result.offset,
        hasMore: result.offset + result.evaluations.length < result.total,
      },
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to list evaluations';
    res.status(500).json({ error: 'ListEvaluationsFailed', message });
  }
}

/**
 * GET /api/projects/:projectId/health
 * Get project health metrics from evaluations
 */
async function getProjectHealthHandler(req: Request, res: Response): Promise<void> {
  try {
    const orgReq = req as OrgContextRequest;
    const { projectId } = req.params;

    // Verify project exists and belongs to org
    const project = await getProjectByIdInOrg(projectId!, orgReq.org.id);
    if (!project) {
      res.status(404).json({ error: 'NotFound', message: 'Project not found' });
      return;
    }

    const metrics = await getProjectHealthMetrics(projectId!);

    res.status(200).json({
      projectId: projectId,
      metrics: {
        totalRuns: metrics.totalRuns,
        totalEvaluations: metrics.totalEvaluations,
        averageScore: metrics.averageScore,
        outcomeBreakdown: metrics.outcomeBreakdown,
        recentTrend: metrics.recentTrend,
        topImprovementAreas: metrics.topImprovementAreas,
      },
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to get project health';
    res.status(500).json({ error: 'GetHealthFailed', message });
  }
}

/**
 * GET /api/runs/:runId/evaluation
 * Get the evaluation for a specific run
 */
async function getRunEvaluationHandler(req: Request, res: Response): Promise<void> {
  try {
    const orgReq = req as OrgContextRequest;
    const { runId } = req.params;

    if (!runId) {
      res.status(400).json({ error: 'ValidationError', message: 'Run ID is required' });
      return;
    }

    // Verify run exists and belongs to org (through project)
    const run = await getRunById(runId);
    if (!run) {
      res.status(404).json({ error: 'NotFound', message: 'Run not found' });
      return;
    }

    // Verify project belongs to org
    const project = await getProjectByIdInOrg(run.projectId, orgReq.org.id);
    if (!project) {
      res.status(404).json({ error: 'NotFound', message: 'Run not found' });
      return;
    }

    const evaluation = await getEvaluationByRunId(runId);

    if (!evaluation) {
      res.status(404).json({ error: 'NotFound', message: 'No evaluation found for this run' });
      return;
    }

    res.status(200).json({
      evaluation: {
        id: evaluation.id,
        evaluatorAgentId: evaluation.evaluatorAgentId,
        runId: evaluation.runId,
        storyId: evaluation.storyId,
        outcome: evaluation.outcome,
        overallScore: evaluation.overallScore,
        scores: evaluation.scores,
        summary: evaluation.summary,
        strengths: evaluation.strengths,
        improvements: evaluation.improvements,
        recommendations: evaluation.recommendations,
        triggeredRerun: evaluation.triggeredRerun,
        rerunId: evaluation.rerunId,
        createdAt: evaluation.createdAt,
      },
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to get evaluation';
    res.status(500).json({ error: 'GetEvaluationFailed', message });
  }
}

/**
 * GET /api/evaluations/:evaluationId
 * Get evaluation details by ID
 */
async function getEvaluationDetailsHandler(req: Request, res: Response): Promise<void> {
  try {
    const orgReq = req as OrgContextRequest;
    const { evaluationId } = req.params;

    if (!evaluationId) {
      res.status(400).json({ error: 'ValidationError', message: 'Evaluation ID is required' });
      return;
    }

    const evaluation = await getEvaluationWithDetails(evaluationId);

    if (!evaluation) {
      res.status(404).json({ error: 'NotFound', message: 'Evaluation not found' });
      return;
    }

    // Verify belongs to org through run -> project chain
    if (evaluation.run) {
      const project = await getProjectByIdInOrg(evaluation.run.projectId, orgReq.org.id);
      if (!project) {
        res.status(404).json({ error: 'NotFound', message: 'Evaluation not found' });
        return;
      }
    }

    res.status(200).json({
      evaluation: {
        id: evaluation.id,
        evaluatorAgentId: evaluation.evaluatorAgentId,
        runId: evaluation.runId,
        storyId: evaluation.storyId,
        outcome: evaluation.outcome,
        overallScore: evaluation.overallScore,
        scores: evaluation.scores,
        summary: evaluation.summary,
        strengths: evaluation.strengths,
        improvements: evaluation.improvements,
        recommendations: evaluation.recommendations,
        triggeredRerun: evaluation.triggeredRerun,
        rerunId: evaluation.rerunId,
        rawResponse: evaluation.rawResponse,
        createdAt: evaluation.createdAt,
        run: evaluation.run
          ? {
              id: evaluation.run.id,
              status: evaluation.run.status,
              agent: evaluation.run.agent,
              durationMs: evaluation.run.durationMs,
              createdAt: evaluation.run.createdAt,
            }
          : null,
        story: evaluation.story
          ? {
              id: evaluation.story.id,
              title: evaluation.story.title,
              status: evaluation.story.status,
            }
          : null,
        evaluatorAgent: evaluation.evaluatorAgent
          ? {
              id: evaluation.evaluatorAgent.id,
              name: evaluation.evaluatorAgent.name,
              type: evaluation.evaluatorAgent.type,
            }
          : null,
      },
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to get evaluation';
    res.status(500).json({ error: 'GetEvaluationFailed', message });
  }
}

/**
 * POST /api/runs/:runId/evaluate
 * Manually trigger evaluation for a run
 */
async function triggerEvaluationHandler(req: Request, res: Response): Promise<void> {
  try {
    const orgReq = req as OrgContextRequest;
    const { runId } = req.params;

    if (!runId) {
      res.status(400).json({ error: 'ValidationError', message: 'Run ID is required' });
      return;
    }

    // Verify run exists
    const run = await getRunById(runId);
    if (!run) {
      res.status(404).json({ error: 'NotFound', message: 'Run not found' });
      return;
    }

    // Verify project belongs to org
    const project = await getProjectByIdInOrg(run.projectId, orgReq.org.id);
    if (!project) {
      res.status(404).json({ error: 'NotFound', message: 'Run not found' });
      return;
    }

    // Check if run is completed
    if (run.status !== 'success' && run.status !== 'failed') {
      res.status(400).json({
        error: 'InvalidRunStatus',
        message: 'Can only evaluate completed runs (success or failed)',
      });
      return;
    }

    // Get PM agent for the project
    const pmAgent = await getProjectPmAgent(run.projectId);
    if (!pmAgent) {
      res.status(400).json({
        error: 'NoPmAgent',
        message: 'No Product Manager agent assigned to this project. Assign a PM agent first.',
      });
      return;
    }

    // Check if evaluation already exists
    const existingEval = await getEvaluationByRunId(runId);
    if (existingEval) {
      res.status(409).json({
        error: 'EvaluationExists',
        message: 'An evaluation already exists for this run',
        evaluationId: existingEval.id,
      });
      return;
    }

    // For now, create a placeholder evaluation
    // The actual evaluation will be performed by the evaluation worker
    // This just queues the evaluation job
    res.status(202).json({
      message: 'Evaluation queued',
      runId: runId,
      pmAgentId: pmAgent.id,
    });

    // TODO: Queue the evaluation job when evaluationQueue is implemented
    // await enqueueEvaluationJob({ runId, projectId: run.projectId, storyId: run.storyId, pmAgentId: pmAgent.id });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to trigger evaluation';
    res.status(500).json({ error: 'TriggerEvaluationFailed', message });
  }
}

// Project evaluations routes
const projectRouter = Router({ mergeParams: true });

projectRouter.get('/evaluations', requireOrgContext, (req: Request, res: Response): void => {
  void listProjectEvaluationsHandler(req, res);
});

projectRouter.get('/health', requireOrgContext, (req: Request, res: Response): void => {
  void getProjectHealthHandler(req, res);
});

// Run evaluation routes
const runRouter = Router({ mergeParams: true });

runRouter.get('/evaluation', requireOrgContext, (req: Request, res: Response): void => {
  void getRunEvaluationHandler(req, res);
});

runRouter.post('/evaluate', requireOrgContext, (req: Request, res: Response): void => {
  void triggerEvaluationHandler(req, res);
});

// Standalone evaluation routes
router.get('/:evaluationId', requireOrgContext, (req: Request, res: Response): void => {
  void getEvaluationDetailsHandler(req, res);
});

export {
  router as evaluationsRouter,
  projectRouter as projectEvaluationsRouter,
  runRouter as runEvaluationsRouter,
};
