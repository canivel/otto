/**
 * PRD (Product Requirements Document) schema
 * Represents versioned PRD content for a project
 */

import { pgTable, uuid, integer, jsonb, timestamp, index, unique } from 'drizzle-orm/pg-core';
import { projects } from './projects.js';

/**
 * PRDs table
 * Stores versioned PRD content as JSONB
 */
export const prds = pgTable(
  'prds',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    projectId: uuid('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    version: integer('version').notNull(),
    content: jsonb('content').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('prds_project_id_idx').on(table.projectId),
    index('prds_version_idx').on(table.version),
    unique('prds_project_version_unique').on(table.projectId, table.version),
  ]
);

export type PRD = typeof prds.$inferSelect;
export type NewPRD = typeof prds.$inferInsert;
