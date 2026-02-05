/**
 * Skills schema
 * Stores skill definitions (SKILL.md content) for platform, org, and project scopes
 */

import {
  pgTable,
  uuid,
  varchar,
  text,
  boolean,
  jsonb,
  timestamp,
  index,
  unique,
} from 'drizzle-orm/pg-core';
import { organizations } from './organizations.js';
import { projects } from './projects.js';

/**
 * Skills table
 * Stores skill definitions at platform, org, or project level
 *
 * Scope rules:
 * - orgId=null, projectId=null → platform skill (global)
 * - orgId set, projectId=null → org-wide skill
 * - orgId set, projectId set → project-specific skill
 */
export const skills = pgTable(
  'skills',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    orgId: uuid('org_id').references(() => organizations.id, { onDelete: 'cascade' }),
    projectId: uuid('project_id').references(() => projects.id, { onDelete: 'cascade' }),
    name: varchar('name', { length: 255 }).notNull(),
    description: text('description').notNull(),
    content: text('content').notNull(),
    category: varchar('category', { length: 100 }),
    isActive: boolean('is_active').notNull().default(true),
    metadata: jsonb('metadata'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('skills_org_id_idx').on(table.orgId),
    index('skills_project_id_idx').on(table.projectId),
    index('skills_name_idx').on(table.name),
    index('skills_category_idx').on(table.category),
    index('skills_is_active_idx').on(table.isActive),
    unique('skills_scope_name_unique').on(table.orgId, table.projectId, table.name),
  ]
);

export type Skill = typeof skills.$inferSelect;
export type NewSkill = typeof skills.$inferInsert;
