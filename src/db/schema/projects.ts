/**
 * Project schema
 * Represents a project within an organization
 */

import { pgTable, uuid, varchar, text, timestamp, pgEnum, index, unique } from 'drizzle-orm/pg-core';
import { organizations } from './organizations.js';

/**
 * Agent enum for default agent selection
 */
export const agentEnum = pgEnum('agent', ['claude', 'openai']);

/**
 * Project status enum
 */
export const projectStatusEnum = pgEnum('project_status', ['active', 'archived', 'paused']);

/**
 * Projects table
 * Stores project configurations linked to organizations
 */
export const projects = pgTable(
  'projects',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    orgId: uuid('org_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    name: varchar('name', { length: 255 }).notNull(),
    slug: varchar('slug', { length: 255 }).notNull(),
    description: text('description'),
    githubRepoUrl: varchar('github_repo_url', { length: 2048 }),
    githubInstallationId: varchar('github_installation_id', { length: 255 }),
    defaultBranch: varchar('default_branch', { length: 255 }).default('main'),
    defaultAgent: agentEnum('default_agent').default('claude'),
    status: projectStatusEnum('status').notNull().default('active'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('projects_org_id_idx').on(table.orgId),
    index('projects_slug_idx').on(table.slug),
    unique('projects_org_slug_unique').on(table.orgId, table.slug),
  ]
);

export type Project = typeof projects.$inferSelect;
export type NewProject = typeof projects.$inferInsert;
