/**
 * Skills routes
 * Handles skill CRUD and planning API endpoints
 */

import { Router, Request, Response } from 'express';
import { requireOrgContext, type OrgContextRequest } from '../middleware/orgContext.js';
import { getProjectByIdInOrg } from '../services/projectService.js';
import {
  getProjectSkills,
  createSkill,
  updateSkill,
  deleteSkill,
  getSkillById,
  loadPlatformSkillsFromDisk,
  seedAgentTypeSkills,
  seedPlatformSkills,
} from '../services/skillService.js';
import { planSkillsForPrd } from '../services/skillPlannerService.js';
import { type PrdContent } from '../services/prdService.js';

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
    res.status(404).json({ error: 'NotFound', message: 'Project not found' });
    return false;
  }
  return true;
}

/**
 * GET /api/projects/:projectId/skills
 * List skills for a project (includes project-specific skills)
 */
async function listProjectSkillsHandler(req: Request, res: Response): Promise<void> {
  try {
    const orgReq = req as OrgContextRequest;
    const { projectId } = req.params;

    if (!projectId) {
      res.status(400).json({ error: 'ValidationError', message: 'Project ID is required' });
      return;
    }

    const projectExists = await verifyProject(projectId, orgReq.org.id, res);
    if (!projectExists) return;

    const projectSkills = await getProjectSkills(projectId);

    res.status(200).json({
      skills: projectSkills.map((s) => ({
        id: s.id,
        name: s.name,
        description: s.description,
        category: s.category,
        isActive: s.isActive,
        metadata: s.metadata,
        createdAt: s.createdAt,
        updatedAt: s.updatedAt,
      })),
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to list skills';
    res.status(500).json({ error: 'ListFailed', message });
  }
}

/**
 * POST /api/projects/:projectId/skills
 * Create a project-specific skill
 */
async function createProjectSkillHandler(req: Request, res: Response): Promise<void> {
  try {
    const orgReq = req as OrgContextRequest;
    const { projectId } = req.params;

    if (!projectId) {
      res.status(400).json({ error: 'ValidationError', message: 'Project ID is required' });
      return;
    }

    const projectExists = await verifyProject(projectId, orgReq.org.id, res);
    if (!projectExists) return;

    const { name, description, content, category, metadata } = req.body;

    if (!name || !description || !content) {
      res.status(400).json({
        error: 'ValidationError',
        message: 'name, description, and content are required',
      });
      return;
    }

    const skill = await createSkill({
      orgId: orgReq.org.id,
      projectId,
      name,
      description,
      content,
      category,
      metadata,
    });

    res.status(201).json({ skill });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to create skill';
    res.status(500).json({ error: 'CreateFailed', message });
  }
}

/**
 * PUT /api/projects/:projectId/skills/:skillId
 * Update a project skill
 */
async function updateProjectSkillHandler(req: Request, res: Response): Promise<void> {
  try {
    const orgReq = req as OrgContextRequest;
    const { projectId, skillId } = req.params;

    if (!projectId || !skillId) {
      res.status(400).json({ error: 'ValidationError', message: 'Project ID and Skill ID are required' });
      return;
    }

    const projectExists = await verifyProject(projectId, orgReq.org.id, res);
    if (!projectExists) return;

    const existing = await getSkillById(skillId);
    if (!existing || existing.projectId !== projectId) {
      res.status(404).json({ error: 'NotFound', message: 'Skill not found' });
      return;
    }

    const { name, description, content, category, metadata } = req.body;
    const skill = await updateSkill(skillId, { name, description, content, category, metadata });

    res.status(200).json({ skill });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to update skill';
    res.status(500).json({ error: 'UpdateFailed', message });
  }
}

/**
 * DELETE /api/projects/:projectId/skills/:skillId
 * Soft-delete a project skill
 */
async function deleteProjectSkillHandler(req: Request, res: Response): Promise<void> {
  try {
    const orgReq = req as OrgContextRequest;
    const { projectId, skillId } = req.params;

    if (!projectId || !skillId) {
      res.status(400).json({ error: 'ValidationError', message: 'Project ID and Skill ID are required' });
      return;
    }

    const projectExists = await verifyProject(projectId, orgReq.org.id, res);
    if (!projectExists) return;

    const existing = await getSkillById(skillId);
    if (!existing || existing.projectId !== projectId) {
      res.status(404).json({ error: 'NotFound', message: 'Skill not found' });
      return;
    }

    await deleteSkill(skillId);
    res.status(200).json({ message: 'Skill deleted' });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to delete skill';
    res.status(500).json({ error: 'DeleteFailed', message });
  }
}

/**
 * GET /api/skills/platform
 * List all platform (built-in) skills
 */
async function listPlatformSkillsHandler(_req: Request, res: Response): Promise<void> {
  try {
    const platformSkills = loadPlatformSkillsFromDisk();
    res.status(200).json({
      skills: platformSkills.map((s) => ({
        name: s.name,
        description: s.description,
        category: s.category,
        source: s.source,
      })),
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to list platform skills';
    res.status(500).json({ error: 'ListFailed', message });
  }
}

/**
 * POST /api/projects/:projectId/skills/plan
 * Trigger skill planning for a project based on its PRD
 */
async function planSkillsHandler(req: Request, res: Response): Promise<void> {
  try {
    const orgReq = req as OrgContextRequest;
    const { projectId } = req.params;

    if (!projectId) {
      res.status(400).json({ error: 'ValidationError', message: 'Project ID is required' });
      return;
    }

    const projectExists = await verifyProject(projectId, orgReq.org.id, res);
    if (!projectExists) return;

    const prdContent = req.body as PrdContent;
    if (!prdContent || !prdContent.stories) {
      res.status(400).json({ error: 'ValidationError', message: 'PRD content with stories is required' });
      return;
    }

    const plan = await planSkillsForPrd(projectId, prdContent, orgReq.org.id);

    res.status(200).json({
      plan: {
        recommended: plan.recommended,
        generated: plan.generated.map((s) => ({ name: s.name, description: s.description, category: s.category })),
      },
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to plan skills';
    res.status(500).json({ error: 'PlanFailed', message });
  }
}

/**
 * POST /api/skills/seed
 * Seed agent-type skill mappings and platform skills (admin endpoint)
 */
async function seedSkillsHandler(_req: Request, res: Response): Promise<void> {
  try {
    await seedAgentTypeSkills();
    await seedPlatformSkills();
    res.status(200).json({ message: 'Skills seeded successfully' });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to seed skills';
    res.status(500).json({ error: 'SeedFailed', message });
  }
}

// Wire up routes
// Project-scoped routes (mounted under /api/projects/:projectId/skills)
router.get('/', requireOrgContext, (req: Request, res: Response): void => {
  void listProjectSkillsHandler(req, res);
});

router.post('/', requireOrgContext, (req: Request, res: Response): void => {
  void createProjectSkillHandler(req, res);
});

router.post('/plan', requireOrgContext, (req: Request, res: Response): void => {
  void planSkillsHandler(req, res);
});

router.put('/:skillId', requireOrgContext, (req: Request, res: Response): void => {
  void updateProjectSkillHandler(req, res);
});

router.delete('/:skillId', requireOrgContext, (req: Request, res: Response): void => {
  void deleteProjectSkillHandler(req, res);
});

export { router as skillsRouter };

// Standalone routes (mounted at /api/skills)
export const skillsStandaloneRouter = Router();

skillsStandaloneRouter.get('/platform', (_req: Request, res: Response): void => {
  void listPlatformSkillsHandler(_req, res);
});

skillsStandaloneRouter.post('/seed', (_req: Request, res: Response): void => {
  void seedSkillsHandler(_req, res);
});
