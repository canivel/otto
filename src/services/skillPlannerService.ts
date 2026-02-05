/**
 * Skill Planner Service
 * Analyzes PRDs and feature requests to recommend and generate project-specific skills.
 * Called automatically when PRDs are created or feature requests are processed.
 */

import { type PrdContent } from './prdService.js';
import { createSkill, getProjectSkills, loadPlatformSkillsFromDisk } from './skillService.js';

// ============================================================================
// Types
// ============================================================================

interface SkillPlan {
  recommended: string[];
  generated: GeneratedSkill[];
}

interface GeneratedSkill {
  name: string;
  description: string;
  content: string;
  category: string;
}

// ============================================================================
// Stack → Skill Mapping
// ============================================================================

/**
 * Maps tech stack entries to relevant platform skill names
 */
const STACK_SKILL_MAP: Record<string, string[]> = {
  // Frontend
  react: ['react-patterns', 'testing-react', 'accessibility'],
  'react-native': ['react-patterns', 'testing-react'],
  next: ['react-patterns', 'testing-react', 'deployment'],
  nextjs: ['react-patterns', 'testing-react', 'deployment'],
  vue: ['testing-e2e'],
  svelte: ['testing-e2e'],
  tailwind: ['react-patterns', 'accessibility'],
  css: ['accessibility'],

  // Backend
  express: ['api-design', 'testing-api', 'security-audit'],
  fastify: ['api-design', 'testing-api', 'security-audit'],
  node: ['api-design', 'testing-api', 'typescript-patterns'],
  nodejs: ['api-design', 'testing-api', 'typescript-patterns'],

  // Database
  postgres: ['database-patterns'],
  postgresql: ['database-patterns'],
  mysql: ['database-patterns'],
  sqlite: ['database-patterns'],
  drizzle: ['database-patterns'],
  prisma: ['database-patterns'],

  // Infrastructure
  docker: ['docker-patterns'],
  kubernetes: ['docker-patterns', 'deployment'],
  vercel: ['deployment', 'ci-cd'],
  railway: ['deployment', 'ci-cd'],
  aws: ['deployment', 'ci-cd', 'docker-patterns'],

  // Languages
  typescript: ['typescript-patterns'],

  // Testing
  vitest: ['testing-react', 'testing-api'],
  jest: ['testing-react', 'testing-api'],
  playwright: ['testing-e2e'],
  cypress: ['testing-e2e'],
};

/**
 * Story title/description patterns that suggest skill needs
 */
const STORY_SKILL_PATTERNS: { pattern: RegExp; skills: string[] }[] = [
  { pattern: /\b(test|testing|spec|coverage)\b/i, skills: ['testing-react', 'testing-api'] },
  { pattern: /\b(e2e|end.to.end|playwright|cypress)\b/i, skills: ['testing-e2e'] },
  { pattern: /\b(api|endpoint|route|rest)\b/i, skills: ['api-design', 'testing-api'] },
  { pattern: /\b(database|migration|schema|query|sql)\b/i, skills: ['database-patterns'] },
  { pattern: /\b(component|ui|frontend|page|view|form)\b/i, skills: ['react-patterns', 'accessibility'] },
  { pattern: /\b(docker|container|image)\b/i, skills: ['docker-patterns'] },
  { pattern: /\b(deploy|ci|cd|pipeline|github.actions)\b/i, skills: ['ci-cd', 'deployment'] },
  { pattern: /\b(security|auth|permission|encrypt)\b/i, skills: ['security-audit'] },
  { pattern: /\b(performance|optimize|cache|lazy)\b/i, skills: ['performance-audit'] },
  { pattern: /\b(accessible|a11y|wcag|aria|screen.reader)\b/i, skills: ['accessibility'] },
];

// ============================================================================
// Planning Functions
// ============================================================================

/**
 * Analyze a PRD and plan which skills are needed for the project
 */
export async function planSkillsForPrd(
  projectId: string,
  prdContent: PrdContent,
  orgId?: string
): Promise<SkillPlan> {
  const recommendedSkills = new Set<string>();

  // Always include commit skill
  recommendedSkills.add('commit');

  // 1. Analyze tech stack
  if (prdContent.stack) {
    for (const [key, value] of Object.entries(prdContent.stack)) {
      const normalizedKey = key.toLowerCase().replace(/[^a-z]/g, '');
      const normalizedValue = (value as string).toLowerCase().replace(/[^a-z]/g, '');

      for (const [stackKey, skillNames] of Object.entries(STACK_SKILL_MAP)) {
        if (normalizedKey.includes(stackKey) || normalizedValue.includes(stackKey)) {
          for (const skill of skillNames) {
            recommendedSkills.add(skill);
          }
        }
      }
    }
  }

  // 2. Analyze stories for skill needs
  if (prdContent.stories) {
    for (const story of prdContent.stories) {
      const text = `${story.title} ${story.description || ''}`;
      for (const { pattern, skills: skillNames } of STORY_SKILL_PATTERNS) {
        if (pattern.test(text)) {
          for (const skill of skillNames) {
            recommendedSkills.add(skill);
          }
        }
      }
    }
  }

  // 3. Filter to only skills that exist as platform skills
  const platformSkills = loadPlatformSkillsFromDisk();
  const platformSkillNames = new Set(platformSkills.map((s) => s.name));
  const validRecommended = Array.from(recommendedSkills).filter((s) => platformSkillNames.has(s));

  // 4. Generate project-specific skills based on stack patterns
  const generated = generateProjectSpecificSkills(prdContent);

  const plan: SkillPlan = {
    recommended: validRecommended,
    generated,
  };

  // 5. Apply the plan - create project skills in DB
  await applySkillPlan(projectId, plan, orgId);

  return plan;
}

/**
 * Analyze a feature request and plan skills
 */
export async function planSkillsForFeature(
  projectId: string,
  featureTitle: string,
  featureDescription: string,
  orgId?: string
): Promise<SkillPlan> {
  const recommendedSkills = new Set<string>();
  recommendedSkills.add('commit');

  const text = `${featureTitle} ${featureDescription}`;
  for (const { pattern, skills: skillNames } of STORY_SKILL_PATTERNS) {
    if (pattern.test(text)) {
      for (const skill of skillNames) {
        recommendedSkills.add(skill);
      }
    }
  }

  const platformSkills = loadPlatformSkillsFromDisk();
  const platformSkillNames = new Set(platformSkills.map((s) => s.name));
  const validRecommended = Array.from(recommendedSkills).filter((s) => platformSkillNames.has(s));

  const plan: SkillPlan = {
    recommended: validRecommended,
    generated: [],
  };

  // Don't re-apply if project already has skills — features add to existing
  await applySkillPlan(projectId, plan, orgId);

  return plan;
}

// ============================================================================
// Project-Specific Skill Generation
// ============================================================================

/**
 * Generate project-specific skills based on PRD content
 */
function generateProjectSpecificSkills(prdContent: PrdContent): GeneratedSkill[] {
  const generated: GeneratedSkill[] = [];
  const stack = prdContent.stack ?? {};

  // Generate a project conventions skill if we have enough stack info
  if (Object.keys(stack).length >= 3) {
    const stackLines = Object.entries(stack)
      .map(([key, value]) => `- **${key}**: ${value}`)
      .join('\n');

    const qualityGates = (prdContent.qualityGates ?? [])
      .map((g) => `- \`${g}\``)
      .join('\n');

    generated.push({
      name: 'project-conventions',
      description: `Project-specific conventions and patterns for ${prdContent.project || 'this project'}.`,
      category: 'project',
      content: `---
name: project-conventions
description: Project-specific conventions and tech stack patterns for ${prdContent.project || 'this project'}.
---

# Project Conventions

## Tech Stack
${stackLines}

## Quality Gates
${qualityGates || '- No specific quality gates defined'}

## Project Goals
${(prdContent.goals ?? []).map((g) => `- ${g}`).join('\n') || '- See PRD for goals'}

## Non-Goals
${(prdContent.nonGoals ?? []).map((g) => `- ${g}`).join('\n') || '- None specified'}

## Key Rules
- Follow the tech stack listed above — do not introduce new dependencies without justification.
- Run all quality gates before committing.
- Keep changes scoped to the assigned story only.
- Read AGENTS.md if it exists for project-specific build/test commands.
`,
    });
  }

  return generated;
}

// ============================================================================
// Plan Application
// ============================================================================

/**
 * Apply a skill plan — create project skills in the database
 */
async function applySkillPlan(
  projectId: string,
  plan: SkillPlan,
  orgId?: string
): Promise<void> {
  // Check existing project skills to avoid duplicates
  const existing = await getProjectSkills(projectId);
  const existingNames = new Set(existing.map((s) => s.name));

  // Create generated skills
  for (const skill of plan.generated) {
    if (existingNames.has(skill.name)) continue;

    try {
      await createSkill({
        orgId: orgId ?? null,
        projectId,
        name: skill.name,
        description: skill.description,
        content: skill.content,
        category: skill.category,
      });
    } catch (error) {
      console.warn(`[SkillPlanner] Failed to create skill ${skill.name}:`, error);
    }
  }

  console.log(
    `[SkillPlanner] Plan applied for project ${projectId}: ` +
    `${plan.recommended.length} recommended, ${plan.generated.length} generated`
  );
}
