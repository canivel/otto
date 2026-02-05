/**
 * PRD (Product Requirements Document) service
 * Handles CRUD operations for PRDs and story extraction
 */

import { eq, and, desc, count, sql } from 'drizzle-orm';
import { getDb } from '../db/index.js';
import {
  prds,
  stories,
  auditLogs,
  type PRD,
  type NewPRD,
  type Story,
  type NewStory,
} from '../db/schema/index.js';
import { planSkillsForPrd } from './skillPlannerService.js';
import { generateQuestionsForPrd } from './pmQuestionService.js';

/**
 * Story data from PRD JSON
 */
export interface PrdStory {
  id: string;
  title: string;
  status?: 'open' | 'in_progress' | 'done' | 'blocked';
  dependsOn?: string[];
  description?: string;
  acceptanceCriteria?: string[];
}

/**
 * Provider recommendation for a specific purpose
 */
export interface ProviderRecommendation {
  provider: string;
  purpose: 'hosting' | 'database' | 'auth' | 'storage' | 'serverless';
  tier: 'recommended' | 'suitable' | 'possible';
  pros: string[];
  cons: string[];
  estimatedMonthlyCost?: string;
  setupComplexity: 'low' | 'medium' | 'high';
}

/**
 * Selected providers for the project (can have multiple)
 */
export interface SelectedProviders {
  hosting?: string;      // e.g., 'vercel', 'railway', 'aws_ecs'
  database?: string;     // e.g., 'supabase', 'railway', 'gcp_firebase'
  auth?: string;         // e.g., 'clerk', 'supabase', 'gcp_firebase'
  storage?: string;      // e.g., 'supabase', 'aws_s3_cloudfront'
  serverless?: string;   // e.g., 'aws_lambda', 'vercel'
}

/**
 * Deployment configuration in PRD
 */
export interface PrdDeploymentConfig {
  projectType?: 'frontend' | 'backend' | 'fullstack' | 'static' | 'api';
  detectedFrameworks?: string[];
  recommendedProviders?: ProviderRecommendation[];
  /** @deprecated Use selectedProviders instead */
  selectedProvider?: string;
  /** Selected providers for different purposes (hosting, database, auth, etc.) */
  selectedProviders?: SelectedProviders;
  environments?: ('development' | 'staging' | 'production')[];
  buildCommand?: string;
  outputDirectory?: string;
  requiredEnvVars?: Array<{
    key: string;
    description: string;
    required: boolean;
    example?: string;
  }>;
}

/**
 * PRD content structure (Otto format)
 */
export interface PrdContent {
  version: number;
  project: string;
  overview?: string;
  goals?: string[];
  nonGoals?: string[];
  successMetrics?: string[];
  openQuestions?: string[];
  stack?: Record<string, string>;
  routes?: Array<{ path: string; name: string; purpose?: string }>;
  uiNotes?: string[];
  dataModel?: Array<{ entity: string; fields: string[] }>;
  importFormat?: {
    description?: string;
    example?: Record<string, unknown>;
  };
  rules?: string[];
  qualityGates?: string[];
  stories: PrdStory[];
  /** Deployment configuration for the project */
  deployment?: PrdDeploymentConfig;
}

/**
 * Validation error for PRD structure
 */
export interface ValidationError {
  field: string;
  message: string;
}

/**
 * Result of PRD validation
 */
export interface ValidationResult {
  valid: boolean;
  errors: ValidationError[];
}

/**
 * Result of listing PRD versions
 */
export interface ListPrdVersionsResult {
  versions: Array<{
    id: string;
    name: string;
    version: number;
    createdAt: Date;
  }>;
  total: number;
}

/**
 * Audit log context for recording mutations
 */
export interface AuditContext {
  userId: string;
  orgId: string;
  ipAddress?: string;
}

/**
 * Log an audit event for PRD mutations
 */
async function logAuditEvent(
  context: AuditContext,
  action: string,
  resourceId: string,
  metadata?: Record<string, unknown>
): Promise<void> {
  const db = getDb();
  await db.insert(auditLogs).values({
    orgId: context.orgId,
    userId: context.userId,
    action,
    resourceType: 'prd',
    resourceId,
    metadata,
    ipAddress: context.ipAddress,
  });
}

/**
 * Validate PRD content against Otto format
 *
 * @param content - PRD content to validate
 * @returns Validation result with errors if invalid
 */
export function validatePrdContent(content: unknown): ValidationResult {
  const errors: ValidationError[] = [];

  if (!content || typeof content !== 'object') {
    return {
      valid: false,
      errors: [{ field: 'root', message: 'PRD content must be an object' }],
    };
  }

  const prd = content as Record<string, unknown>;

  // Required fields
  if (typeof prd['version'] !== 'number') {
    errors.push({ field: 'version', message: 'version must be a number' });
  }

  if (typeof prd['project'] !== 'string' || prd['project'].trim() === '') {
    errors.push({ field: 'project', message: 'project must be a non-empty string' });
  }

  if (!Array.isArray(prd['stories'])) {
    errors.push({ field: 'stories', message: 'stories must be an array' });
  } else {
    // Validate each story
    const storiesArr = prd['stories'] as unknown[];
    storiesArr.forEach((story, index) => {
      if (!story || typeof story !== 'object') {
        errors.push({ field: `stories[${index}]`, message: 'story must be an object' });
        return;
      }

      const s = story as Record<string, unknown>;

      if (typeof s['id'] !== 'string' || s['id'].trim() === '') {
        errors.push({ field: `stories[${index}].id`, message: 'story id must be a non-empty string' });
      }

      if (typeof s['title'] !== 'string' || s['title'].trim() === '') {
        errors.push({ field: `stories[${index}].title`, message: 'story title must be a non-empty string' });
      }

      // Optional status validation
      if (s['status'] !== undefined) {
        const validStatuses = ['open', 'in_progress', 'done', 'blocked'];
        if (!validStatuses.includes(s['status'] as string)) {
          errors.push({
            field: `stories[${index}].status`,
            message: `status must be one of: ${validStatuses.join(', ')}`,
          });
        }
      }

      // Optional dependsOn validation
      if (s['dependsOn'] !== undefined && !Array.isArray(s['dependsOn'])) {
        errors.push({
          field: `stories[${index}].dependsOn`,
          message: 'dependsOn must be an array',
        });
      }

      // Optional acceptanceCriteria validation
      if (s['acceptanceCriteria'] !== undefined && !Array.isArray(s['acceptanceCriteria'])) {
        errors.push({
          field: `stories[${index}].acceptanceCriteria`,
          message: 'acceptanceCriteria must be an array',
        });
      }
    });
  }

  // Optional field validations
  if (prd['overview'] !== undefined && typeof prd['overview'] !== 'string') {
    errors.push({ field: 'overview', message: 'overview must be a string' });
  }

  if (prd['goals'] !== undefined && !Array.isArray(prd['goals'])) {
    errors.push({ field: 'goals', message: 'goals must be an array' });
  }

  if (prd['nonGoals'] !== undefined && !Array.isArray(prd['nonGoals'])) {
    errors.push({ field: 'nonGoals', message: 'nonGoals must be an array' });
  }

  if (prd['qualityGates'] !== undefined && !Array.isArray(prd['qualityGates'])) {
    errors.push({ field: 'qualityGates', message: 'qualityGates must be an array' });
  }

  return {
    valid: errors.length === 0,
    errors,
  };
}

/**
 * Get the current (latest version) PRD for a project, optionally filtered by name.
 *
 * @param projectId - Project ID
 * @param prdName - PRD name (defaults to 'Main PRD')
 * @returns Latest PRD or null if none exists
 */
export async function getCurrentPrd(projectId: string, prdName?: string): Promise<PRD | null> {
  const db = getDb();

  const conditions = [eq(prds.projectId, projectId)];
  if (prdName) {
    conditions.push(eq(prds.name, prdName));
  }

  const result = await db
    .select()
    .from(prds)
    .where(and(...conditions))
    .orderBy(desc(prds.version))
    .limit(1);

  return result[0] ?? null;
}

/**
 * List all distinct PRDs for a project (grouped by name, showing latest version of each).
 */
export async function listProjectPrds(projectId: string): Promise<PRD[]> {
  const db = getDb();

  // Get the latest version of each named PRD using a subquery
  const result = await db
    .select()
    .from(prds)
    .where(
      and(
        eq(prds.projectId, projectId),
        eq(
          prds.version,
          sql`(SELECT MAX(p2.version) FROM prds p2 WHERE p2.project_id = ${prds.projectId} AND p2.name = ${prds.name})`
        )
      )
    )
    .orderBy(prds.name);

  return result;
}

/**
 * Get a specific PRD version for a project
 *
 * @param projectId - Project ID
 * @param version - Version number
 * @returns PRD or null if not found
 */
export async function getPrdByVersion(
  projectId: string,
  version: number,
  prdName?: string
): Promise<PRD | null> {
  const db = getDb();

  const conditions = [eq(prds.projectId, projectId), eq(prds.version, version)];
  if (prdName) {
    conditions.push(eq(prds.name, prdName));
  }

  const result = await db
    .select()
    .from(prds)
    .where(and(...conditions))
    .limit(1);

  return result[0] ?? null;
}

/**
 * List all PRD versions for a project
 *
 * @param projectId - Project ID
 * @returns List of PRD versions with metadata
 */
export async function listPrdVersions(
  projectId: string,
  prdName?: string
): Promise<ListPrdVersionsResult> {
  const db = getDb();

  const conditions = [eq(prds.projectId, projectId)];
  if (prdName) {
    conditions.push(eq(prds.name, prdName));
  }

  const versionList = await db
    .select({
      id: prds.id,
      name: prds.name,
      version: prds.version,
      createdAt: prds.createdAt,
    })
    .from(prds)
    .where(and(...conditions))
    .orderBy(desc(prds.version));

  const countResult = await db
    .select({ value: count() })
    .from(prds)
    .where(and(...conditions));

  return {
    versions: versionList,
    total: countResult[0]?.value ?? 0,
  };
}

/**
 * Extract and upsert stories from PRD content
 * Stories are upserted based on (prdId, storyId) unique constraint
 *
 * @param prdId - PRD database ID
 * @param prdContent - Validated PRD content
 * @returns Array of created/updated stories
 */
async function upsertStoriesFromPrd(
  prdId: string,
  prdContent: PrdContent
): Promise<Story[]> {
  const db = getDb();
  const upsertedStories: Story[] = [];

  for (const storyData of prdContent.stories) {
    // Map PRD status to database status
    const status = storyData.status ?? 'open';

    const storyValues: NewStory = {
      prdId,
      storyId: storyData.id,
      title: storyData.title,
      description: storyData.description ?? null,
      status,
      dependsOn: storyData.dependsOn ?? null,
      acceptanceCriteria: storyData.acceptanceCriteria ?? null,
    };

    // Use ON CONFLICT DO UPDATE for upsert behavior
    const result = await db
      .insert(stories)
      .values(storyValues)
      .onConflictDoUpdate({
        target: [stories.prdId, stories.storyId],
        set: {
          title: sql`excluded.title`,
          description: sql`excluded.description`,
          status: sql`excluded.status`,
          dependsOn: sql`excluded.depends_on`,
          acceptanceCriteria: sql`excluded.acceptance_criteria`,
        },
      })
      .returning();

    if (result[0]) {
      upsertedStories.push(result[0]);
    }
  }

  return upsertedStories;
}

/**
 * Create or update a PRD for a project
 * If a PRD exists, creates a new version. If not, creates version 1.
 * Also extracts and upserts stories from the PRD content.
 *
 * @param projectId - Project ID
 * @param content - PRD content (must be validated first)
 * @param context - Audit context for logging
 * @returns Created PRD with extracted stories
 */
export async function createOrUpdatePrd(
  projectId: string,
  content: PrdContent,
  context: AuditContext,
  prdName: string = 'Main PRD'
): Promise<{ prd: PRD; stories: Story[] }> {
  const db = getDb();

  // Get current PRD for this name to determine next version
  const currentPrd = await getCurrentPrd(projectId, prdName);
  const nextVersion = currentPrd ? currentPrd.version + 1 : 1;

  // Create new PRD version
  const newPrd: NewPRD = {
    projectId,
    name: prdName,
    version: nextVersion,
    content: content as unknown as Record<string, unknown>,
  };

  const inserted = await db.insert(prds).values(newPrd).returning();

  const prd = inserted[0];
  if (!prd) {
    throw new Error('Failed to create PRD');
  }

  // Extract and upsert stories
  const upsertedStories = await upsertStoriesFromPrd(prd.id, content);

  // Plan skills based on PRD content (non-blocking — don't fail PRD creation if skill planning fails)
  try {
    const skillPlan = await planSkillsForPrd(projectId, content, context.orgId);
    console.log(
      `[PrdService] Skills planned for project ${projectId}: ` +
      `${skillPlan.recommended.length} recommended, ${skillPlan.generated.length} generated`
    );
  } catch (error) {
    console.warn('[PrdService] Skill planning failed (non-fatal):', error);
  }

  // Generate PM questions from PRD analysis (non-blocking)
  try {
    const questions = await generateQuestionsForPrd(
      projectId,
      prd.id,
      content as unknown as Record<string, unknown>,
      context.orgId
    );
    if (questions.length > 0) {
      console.log(
        `[PrdService] Generated ${questions.length} PM questions for PRD ${prd.id} ` +
        `(${questions.filter((q) => q.isBlocking).length} blocking)`
      );
    }
  } catch (error) {
    console.warn('[PrdService] PM question generation failed (non-fatal):', error);
  }

  // Log audit event
  await logAuditEvent(context, 'prd.create', prd.id, {
    projectId,
    version: nextVersion,
    storyCount: content.stories.length,
  });

  return { prd, stories: upsertedStories };
}

/**
 * Get stories for a specific PRD
 *
 * @param prdId - PRD database ID
 * @returns Array of stories
 */
export async function getStoriesByPrdId(prdId: string): Promise<Story[]> {
  const db = getDb();

  return db
    .select()
    .from(stories)
    .where(eq(stories.prdId, prdId))
    .orderBy(stories.storyId);
}

/**
 * Approve a PRD for execution
 */
export async function approvePrd(prdId: string): Promise<PRD> {
  const db = getDb();

  const [updated] = await db
    .update(prds)
    .set({
      status: 'approved',
      reviewedAt: new Date(),
      updatedAt: new Date(),
    })
    .where(eq(prds.id, prdId))
    .returning();

  if (!updated) throw new Error('PRD not found');
  return updated;
}

/**
 * Reject a PRD with review notes
 */
export async function rejectPrd(prdId: string, notes: string): Promise<PRD> {
  const db = getDb();

  const [updated] = await db
    .update(prds)
    .set({
      status: 'rejected',
      reviewedAt: new Date(),
      reviewNotes: notes,
      updatedAt: new Date(),
    })
    .where(eq(prds.id, prdId))
    .returning();

  if (!updated) throw new Error('PRD not found');
  return updated;
}

/**
 * Get the review status of a PRD
 */
export async function getPrdStatus(prdId: string): Promise<string | null> {
  const db = getDb();

  const [result] = await db
    .select({ status: prds.status })
    .from(prds)
    .where(eq(prds.id, prdId))
    .limit(1);

  return result?.status ?? null;
}
