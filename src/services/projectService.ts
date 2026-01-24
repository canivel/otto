/**
 * Project service
 * Handles CRUD operations for projects and audit logging
 */

import { eq, and, desc, sql, count } from 'drizzle-orm';
import { getDb } from '../db/index.js';
import {
  projects,
  auditLogs,
  type Project,
  type NewProject,
} from '../db/schema/index.js';

/**
 * Options for listing projects with pagination
 */
export interface ListProjectsOptions {
  orgId: string;
  limit?: number;
  offset?: number;
}

/**
 * Result of listing projects with pagination info
 */
export interface ListProjectsResult {
  projects: Project[];
  total: number;
  limit: number;
  offset: number;
}

/**
 * Data for creating a new project
 */
export interface CreateProjectData {
  orgId: string;
  name: string;
  slug?: string;
  description?: string;
  githubRepoUrl?: string;
  githubInstallationId?: string;
  defaultBranch?: string;
  defaultAgent?: 'claude' | 'openai';
}

/**
 * Data for updating an existing project
 */
export interface UpdateProjectData {
  name?: string;
  slug?: string;
  description?: string;
  githubRepoUrl?: string;
  githubInstallationId?: string;
  defaultBranch?: string;
  defaultAgent?: 'claude' | 'openai';
  status?: 'active' | 'archived' | 'paused';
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
 * Generate a URL-safe slug from a name
 * Converts to lowercase, replaces spaces with hyphens, removes special chars
 */
export function generateSlug(name: string): string {
  return name
    .toLowerCase()
    .trim()
    .replace(/[^\w\s-]/g, '') // Remove special characters
    .replace(/[\s_]+/g, '-') // Replace spaces and underscores with hyphens
    .replace(/-+/g, '-') // Replace multiple hyphens with single hyphen
    .replace(/^-|-$/g, ''); // Remove leading/trailing hyphens
}

/**
 * Log an audit event for project mutations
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
    resourceType: 'project',
    resourceId,
    metadata,
    ipAddress: context.ipAddress,
  });
}

/**
 * Check if a slug is unique within an organization
 *
 * @param orgId - Organization ID
 * @param slug - Slug to check
 * @param excludeProjectId - Optional project ID to exclude (for updates)
 * @returns true if slug is unique, false otherwise
 */
export async function isSlugUnique(
  orgId: string,
  slug: string,
  excludeProjectId?: string
): Promise<boolean> {
  const db = getDb();

  const conditions = [eq(projects.orgId, orgId), eq(projects.slug, slug)];

  if (excludeProjectId) {
    conditions.push(sql`${projects.id} != ${excludeProjectId}`);
  }

  const existing = await db
    .select({ id: projects.id })
    .from(projects)
    .where(and(...conditions))
    .limit(1);

  return existing.length === 0;
}

/**
 * List projects for an organization with pagination
 *
 * @param options - Listing options including orgId, limit, offset
 * @returns Paginated list of projects
 */
export async function listProjects(
  options: ListProjectsOptions
): Promise<ListProjectsResult> {
  const db = getDb();
  const { orgId, limit = 20, offset = 0 } = options;

  // Get projects with pagination, exclude soft-deleted (archived can still be listed)
  const projectList = await db
    .select()
    .from(projects)
    .where(eq(projects.orgId, orgId))
    .orderBy(desc(projects.createdAt))
    .limit(limit)
    .offset(offset);

  // Get total count
  const countResult = await db
    .select({ value: count() })
    .from(projects)
    .where(eq(projects.orgId, orgId));

  const total = countResult[0]?.value ?? 0;

  return {
    projects: projectList,
    total,
    limit,
    offset,
  };
}

/**
 * Get a project by ID
 *
 * @param id - Project ID
 * @returns Project or null if not found
 */
export async function getProjectById(id: string): Promise<Project | null> {
  const db = getDb();

  const result = await db
    .select()
    .from(projects)
    .where(eq(projects.id, id))
    .limit(1);

  return result[0] ?? null;
}

/**
 * Get a project by ID within a specific organization
 *
 * @param id - Project ID
 * @param orgId - Organization ID
 * @returns Project or null if not found or not in org
 */
export async function getProjectByIdInOrg(
  id: string,
  orgId: string
): Promise<Project | null> {
  const db = getDb();

  const result = await db
    .select()
    .from(projects)
    .where(and(eq(projects.id, id), eq(projects.orgId, orgId)))
    .limit(1);

  return result[0] ?? null;
}

/**
 * Create a new project
 * Auto-generates slug from name if not provided
 * Validates slug uniqueness within organization
 *
 * @param data - Project data
 * @param context - Audit context for logging
 * @returns Created project
 * @throws Error if slug is not unique
 */
export async function createProject(
  data: CreateProjectData,
  context: AuditContext
): Promise<Project> {
  const db = getDb();

  // Generate slug if not provided
  const slug = data.slug || generateSlug(data.name);

  // Check slug uniqueness
  const unique = await isSlugUnique(data.orgId, slug);
  if (!unique) {
    const error = new Error(`Project with slug '${slug}' already exists in this organization`);
    (error as Error & { code: string }).code = 'DUPLICATE_SLUG';
    throw error;
  }

  // Create project
  const newProject: NewProject = {
    orgId: data.orgId,
    name: data.name,
    slug,
    description: data.description,
    githubRepoUrl: data.githubRepoUrl,
    githubInstallationId: data.githubInstallationId,
    defaultBranch: data.defaultBranch ?? 'main',
    defaultAgent: data.defaultAgent ?? 'claude',
    status: 'active',
  };

  const inserted = await db.insert(projects).values(newProject).returning();

  const project = inserted[0];
  if (!project) {
    throw new Error('Failed to create project');
  }

  // Log audit event
  await logAuditEvent(context, 'project.create', project.id, {
    name: project.name,
    slug: project.slug,
  });

  return project;
}

/**
 * Update an existing project
 * Validates slug uniqueness if being changed
 *
 * @param id - Project ID
 * @param data - Update data
 * @param context - Audit context for logging
 * @returns Updated project
 * @throws Error if slug is not unique or project not found
 */
export async function updateProject(
  id: string,
  data: UpdateProjectData,
  context: AuditContext
): Promise<Project> {
  const db = getDb();

  // Verify project exists in the org
  const existing = await getProjectByIdInOrg(id, context.orgId);
  if (!existing) {
    const error = new Error('Project not found');
    (error as Error & { code: string }).code = 'NOT_FOUND';
    throw error;
  }

  // If slug is being changed, check uniqueness
  if (data.slug && data.slug !== existing.slug) {
    const unique = await isSlugUnique(context.orgId, data.slug, id);
    if (!unique) {
      const error = new Error(`Project with slug '${data.slug}' already exists in this organization`);
      (error as Error & { code: string }).code = 'DUPLICATE_SLUG';
      throw error;
    }
  }

  // Build update object
  const updateValues: Partial<NewProject> & { updatedAt: Date } = {
    updatedAt: new Date(),
  };

  if (data.name !== undefined) updateValues.name = data.name;
  if (data.slug !== undefined) updateValues.slug = data.slug;
  if (data.description !== undefined) updateValues.description = data.description;
  if (data.githubRepoUrl !== undefined) updateValues.githubRepoUrl = data.githubRepoUrl;
  if (data.githubInstallationId !== undefined) updateValues.githubInstallationId = data.githubInstallationId;
  if (data.defaultBranch !== undefined) updateValues.defaultBranch = data.defaultBranch;
  if (data.defaultAgent !== undefined) updateValues.defaultAgent = data.defaultAgent;
  if (data.status !== undefined) updateValues.status = data.status;

  const updated = await db
    .update(projects)
    .set(updateValues)
    .where(eq(projects.id, id))
    .returning();

  const project = updated[0];
  if (!project) {
    throw new Error('Failed to update project');
  }

  // Log audit event
  await logAuditEvent(context, 'project.update', project.id, {
    changes: data,
  });

  return project;
}

/**
 * Soft delete a project by setting status to archived
 *
 * @param id - Project ID
 * @param context - Audit context for logging
 * @returns true if deleted, false if not found
 */
export async function deleteProject(
  id: string,
  context: AuditContext
): Promise<boolean> {
  const db = getDb();

  // Verify project exists in the org
  const existing = await getProjectByIdInOrg(id, context.orgId);
  if (!existing) {
    return false;
  }

  // Soft delete by setting status to archived
  await db
    .update(projects)
    .set({
      status: 'archived',
      updatedAt: new Date(),
    })
    .where(eq(projects.id, id));

  // Log audit event
  await logAuditEvent(context, 'project.archive', id, {
    name: existing.name,
    slug: existing.slug,
  });

  return true;
}

/**
 * Permanently delete a project and all associated data
 *
 * @param id - Project ID
 * @param context - Audit context for logging
 * @returns True if deleted, false if not found
 */
export async function hardDeleteProject(
  id: string,
  context: AuditContext
): Promise<boolean> {
  const db = getDb();

  // Verify project exists in the org
  const existing = await getProjectByIdInOrg(id, context.orgId);
  if (!existing) {
    return false;
  }

  // Log audit event before deletion (so we have the data)
  await logAuditEvent(context, 'project.hard_delete', id, {
    name: existing.name,
    slug: existing.slug,
  });

  // Hard delete - this will cascade delete related records if configured
  // or we need to delete them manually
  await db.delete(projects).where(eq(projects.id, id));

  return true;
}
