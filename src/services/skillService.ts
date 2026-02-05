/**
 * Skill Service
 * Handles skill loading, resolution, and management.
 * Skills are loaded from the filesystem (platform skills) and database (project skills).
 */

import { eq, and, isNull, desc } from 'drizzle-orm';
import { getDb } from '../db/index.js';
import {
  skills,
  agentTypeSkills,
  type Skill as SkillRecord,
  type AgentType,
} from '../db/schema/index.js';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

// ============================================================================
// Types
// ============================================================================

export interface SkillDefinition {
  name: string;
  description: string;
  content: string;
  category?: string;
  source: 'platform' | 'agent-type' | 'project';
  metadata?: Record<string, unknown>;
}

export interface SkillForPrompt {
  name: string;
  description: string;
  location: string;
}

export interface CreateSkillData {
  orgId?: string | null;
  projectId?: string | null;
  name: string;
  description: string;
  content: string;
  category?: string;
  metadata?: Record<string, unknown>;
}

// ============================================================================
// Default Agent Type → Skill Mappings
// ============================================================================

export const DEFAULT_AGENT_TYPE_SKILLS: Record<string, { skills: string[]; priority: number }[]> = {
  frontend_developer: [
    { skills: ['commit', 'react-patterns', 'typescript-patterns', 'accessibility'], priority: 10 },
    { skills: ['testing-react', 'dev-browser'], priority: 5 },
  ],
  backend_developer: [
    { skills: ['commit', 'api-design', 'database-patterns', 'typescript-patterns'], priority: 10 },
    { skills: ['testing-api', 'security-audit'], priority: 5 },
  ],
  devops_engineer: [
    { skills: ['commit', 'docker-patterns', 'ci-cd', 'deployment'], priority: 10 },
  ],
  qa_engineer: [
    { skills: ['commit', 'testing-react', 'testing-api', 'testing-e2e'], priority: 10 },
    { skills: ['security-audit', 'performance-audit'], priority: 5 },
  ],
  security_specialist: [
    { skills: ['commit', 'security-audit'], priority: 10 },
    { skills: ['testing-api'], priority: 5 },
  ],
  product_manager: [
    { skills: ['prd', 'web-browse'], priority: 10 },
  ],
  architect: [
    { skills: ['commit', 'api-design', 'database-patterns', 'react-patterns', 'typescript-patterns'], priority: 10 },
    { skills: ['docker-patterns'], priority: 5 },
  ],
  data_engineer: [
    { skills: ['commit', 'database-patterns', 'api-design'], priority: 10 },
    { skills: ['testing-api'], priority: 5 },
  ],
  infrastructure_engineer: [
    { skills: ['commit', 'docker-patterns', 'ci-cd', 'deployment'], priority: 10 },
  ],
  marketing_designer: [
    { skills: ['commit', 'react-patterns', 'accessibility'], priority: 10 },
  ],
};

// ============================================================================
// Platform Skill Loading
// ============================================================================

/**
 * Parse YAML frontmatter from a SKILL.md file
 */
function parseFrontmatter(content: string): { name: string; description: string; metadata?: Record<string, unknown> } {
  const match = content.match(/^---\r?\n([\s\S]*?)\r?\n---/);
  if (!match) {
    return { name: 'unknown', description: '' };
  }

  const yaml = match[1]!;
  const nameMatch = yaml.match(/^name:\s*(.+)$/m);
  const descMatch = yaml.match(/^description:\s*(?:"([^"]+)"|'([^']+)'|(.+))$/m);

  return {
    name: nameMatch?.[1]?.trim() ?? 'unknown',
    description: descMatch ? (descMatch[1] ?? descMatch[2] ?? descMatch[3] ?? '').trim() : '',
  };
}

/**
 * Load platform skills from the skills/ directory
 */
export function loadPlatformSkillsFromDisk(): SkillDefinition[] {
  const __filename = fileURLToPath(import.meta.url);
  const __dirname = path.dirname(__filename);
  const skillsDir = path.resolve(__dirname, '../../skills');

  if (!fs.existsSync(skillsDir)) {
    console.warn('[SkillService] Skills directory not found:', skillsDir);
    return [];
  }

  const skillDirs = fs.readdirSync(skillsDir, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => d.name);

  const platformSkills: SkillDefinition[] = [];

  for (const dir of skillDirs) {
    const skillMdPath = path.join(skillsDir, dir, 'SKILL.md');
    if (!fs.existsSync(skillMdPath)) continue;

    const content = fs.readFileSync(skillMdPath, 'utf-8');
    const frontmatter = parseFrontmatter(content);

    platformSkills.push({
      name: frontmatter.name !== 'unknown' ? frontmatter.name : dir,
      description: frontmatter.description,
      content,
      category: inferCategory(dir),
      source: 'platform',
    });
  }

  return platformSkills;
}

/**
 * Infer skill category from directory name
 */
function inferCategory(dirName: string): string {
  if (dirName.startsWith('testing-')) return 'testing';
  if (['react-patterns', 'api-design', 'database-patterns', 'typescript-patterns'].includes(dirName)) return 'coding-patterns';
  if (['docker-patterns', 'ci-cd', 'deployment'].includes(dirName)) return 'infrastructure';
  if (['security-audit', 'performance-audit', 'accessibility'].includes(dirName)) return 'quality';
  if (['commit', 'dev-browser', 'web-browse'].includes(dirName)) return 'tools';
  if (dirName === 'prd') return 'planning';
  return 'general';
}

// ============================================================================
// Skill Resolution
// ============================================================================

/**
 * Get all skills for a specific run based on agent type and project
 */
export async function getSkillsForRun(params: {
  agentType?: AgentType | null;
  projectId: string;
}): Promise<SkillDefinition[]> {
  const { agentType, projectId } = params;
  const skillMap = new Map<string, SkillDefinition>();

  // 1. Load platform skills (lowest precedence)
  const platformSkills = loadPlatformSkillsFromDisk();
  for (const skill of platformSkills) {
    skillMap.set(skill.name, skill);
  }

  // 2. Filter to agent-type skills if agent type specified
  if (agentType) {
    const db = getDb();
    const agentSkillNames = await db
      .select({ skillName: agentTypeSkills.skillName })
      .from(agentTypeSkills)
      .where(eq(agentTypeSkills.agentType, agentType))
      .orderBy(desc(agentTypeSkills.priority));

    if (agentSkillNames.length > 0) {
      const allowedNames = new Set(agentSkillNames.map((s) => s.skillName));
      // Keep only skills that match the agent's skill set
      const agentFilteredSkills = new Map<string, SkillDefinition>();
      for (const [name, skill] of skillMap) {
        if (allowedNames.has(name)) {
          agentFilteredSkills.set(name, { ...skill, source: 'agent-type' });
        }
      }
      // Replace with filtered set but keep project skills later
      skillMap.clear();
      for (const [name, skill] of agentFilteredSkills) {
        skillMap.set(name, skill);
      }
    }
  }

  // 3. Load project-specific skills (highest precedence)
  const projectSkills = await getProjectSkills(projectId);
  for (const ps of projectSkills) {
    const skillDef: SkillDefinition = {
      name: ps.name,
      description: ps.description,
      content: ps.content,
      source: 'project',
    };
    if (ps.category) skillDef.category = ps.category;
    if (ps.metadata) skillDef.metadata = ps.metadata as Record<string, unknown>;
    skillMap.set(ps.name, skillDef);
  }

  return Array.from(skillMap.values());
}

/**
 * Get project-specific skills from DB
 */
export async function getProjectSkills(projectId: string): Promise<SkillRecord[]> {
  const db = getDb();
  return db
    .select()
    .from(skills)
    .where(and(eq(skills.projectId, projectId), eq(skills.isActive, true)));
}

/**
 * Get platform skills from DB (orgId=null, projectId=null)
 */
export async function getPlatformSkillsFromDb(): Promise<SkillRecord[]> {
  const db = getDb();
  return db
    .select()
    .from(skills)
    .where(and(isNull(skills.orgId), isNull(skills.projectId), eq(skills.isActive, true)));
}

// ============================================================================
// Prompt Formatting
// ============================================================================

/**
 * Format skills as XML block for prompt injection
 */
export function formatSkillsForPrompt(
  skillDefs: SkillDefinition[],
  repoRoot: string = '/workspace/repo'
): string {
  if (skillDefs.length === 0) return '';

  const skillsXml = skillDefs
    .map((skill) => {
      const escapedName = escapeXml(skill.name);
      const escapedDesc = escapeXml(skill.description);
      const location = `${repoRoot}/.otto/skills/${skill.name}/SKILL.md`;
      return `  <skill>
    <name>${escapedName}</name>
    <description>${escapedDesc}</description>
    <location>${location}</location>
    <source>${skill.source}</source>
  </skill>`;
    })
    .join('\n');

  return `## Available Skills
The following skills are available to assist your work. Each skill has detailed documentation
at its listed path. Read the SKILL.md file when you need to use a skill.

<available_skills>
${skillsXml}
</available_skills>

When you need to use a skill, read its SKILL.md file for detailed instructions.
Skills with source "project" contain patterns unique to this codebase.`;
}

function escapeXml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

// ============================================================================
// CRUD Operations
// ============================================================================

/**
 * Create a new skill
 */
export async function createSkill(data: CreateSkillData): Promise<SkillRecord> {
  const db = getDb();
  const result = await db
    .insert(skills)
    .values({
      orgId: data.orgId ?? undefined,
      projectId: data.projectId ?? undefined,
      name: data.name,
      description: data.description,
      content: data.content,
      category: data.category,
      metadata: data.metadata,
    })
    .returning();
  return result[0]!;
}

/**
 * Update an existing skill
 */
export async function updateSkill(
  id: string,
  data: Partial<Pick<CreateSkillData, 'name' | 'description' | 'content' | 'category' | 'metadata'>>
): Promise<SkillRecord | null> {
  const db = getDb();
  const result = await db
    .update(skills)
    .set({ ...data, updatedAt: new Date() })
    .where(eq(skills.id, id))
    .returning();
  return result[0] ?? null;
}

/**
 * Soft-delete a skill
 */
export async function deleteSkill(id: string): Promise<void> {
  const db = getDb();
  await db.update(skills).set({ isActive: false, updatedAt: new Date() }).where(eq(skills.id, id));
}

/**
 * Get a skill by ID
 */
export async function getSkillById(id: string): Promise<SkillRecord | null> {
  const db = getDb();
  const result = await db.select().from(skills).where(eq(skills.id, id)).limit(1);
  return result[0] ?? null;
}

// ============================================================================
// Seeding
// ============================================================================

/**
 * Seed default agent-type-to-skill mappings
 */
export async function seedAgentTypeSkills(): Promise<void> {
  const db = getDb();

  for (const [agentType, skillGroups] of Object.entries(DEFAULT_AGENT_TYPE_SKILLS)) {
    for (const group of skillGroups) {
      for (const skillName of group.skills) {
        try {
          await db
            .insert(agentTypeSkills)
            .values({
              agentType: agentType as AgentType,
              skillName,
              priority: group.priority,
            })
            .onConflictDoNothing();
        } catch {
          // Skip duplicates silently
        }
      }
    }
  }

  console.log('[SkillService] Seeded agent-type skill mappings');
}

/**
 * Seed platform skills into the database
 */
export async function seedPlatformSkills(): Promise<void> {
  const platformSkills = loadPlatformSkillsFromDisk();

  const db = getDb();
  for (const skill of platformSkills) {
    try {
      await db
        .insert(skills)
        .values({
          orgId: undefined,
          projectId: undefined,
          name: skill.name,
          description: skill.description,
          content: skill.content,
          category: skill.category,
          metadata: skill.metadata,
        })
        .onConflictDoNothing();
    } catch {
      // Skip duplicates silently
    }
  }

  console.log(`[SkillService] Seeded ${platformSkills.length} platform skills`);
}
