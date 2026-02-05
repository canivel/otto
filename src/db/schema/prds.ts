/**
 * PRD (Product Requirements Document) schema
 * Represents versioned PRD content for a project
 */

import { pgTable, uuid, integer, jsonb, timestamp, index, unique, boolean, varchar, pgEnum, text } from 'drizzle-orm/pg-core';
import { projects } from './projects.js';

/**
 * PRD status enum for review workflow
 */
export const prdStatusEnum = pgEnum('prd_status', ['draft', 'pending_review', 'approved', 'rejected']);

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
    name: varchar('name', { length: 255 }).notNull().default('Main PRD'),
    version: integer('version').notNull(),
    content: jsonb('content').notNull(),
    // Flag to distinguish mini-PRDs (generated for single features) from full PRDs
    isMiniPrd: boolean('is_mini_prd').default(false),
    // Link to feature request if this is a mini-PRD
    featureRequestId: uuid('feature_request_id'),
    // Review workflow status
    status: prdStatusEnum('status').notNull().default('pending_review'),
    reviewedAt: timestamp('reviewed_at', { withTimezone: true }),
    reviewNotes: text('review_notes'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('prds_project_id_idx').on(table.projectId),
    index('prds_version_idx').on(table.version),
    index('prds_feature_request_id_idx').on(table.featureRequestId),
    index('prds_is_mini_prd_idx').on(table.isMiniPrd),
    index('prds_name_idx').on(table.name),
    unique('prds_project_name_version_unique').on(table.projectId, table.name, table.version),
  ]
);

export type PRD = typeof prds.$inferSelect;
export type NewPRD = typeof prds.$inferInsert;
