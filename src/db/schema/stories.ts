/**
 * Story schema
 * Represents individual stories extracted from a PRD
 */

import { pgTable, uuid, varchar, text, timestamp, pgEnum, index, unique, integer, boolean } from 'drizzle-orm/pg-core';
import { prds } from './prds.js';
import { featureRequests } from './featureRequests.js';

/**
 * Story status enum
 */
export const storyStatusEnum = pgEnum('story_status', ['open', 'in_progress', 'done', 'blocked']);

/**
 * Stories table
 * Stores individual stories linked to PRDs
 */
export const stories = pgTable(
  'stories',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    prdId: uuid('prd_id')
      .notNull()
      .references(() => prds.id, { onDelete: 'cascade' }),
    storyId: varchar('story_id', { length: 50 }).notNull(), // e.g., "US-001"
    title: varchar('title', { length: 500 }).notNull(),
    description: text('description'),
    status: storyStatusEnum('status').notNull().default('open'),
    dependsOn: text('depends_on').array(), // Array of story IDs like ["US-001", "US-002"]
    acceptanceCriteria: text('acceptance_criteria').array(),
    // Priority for orchestration (0-100, higher = more urgent)
    priority: integer('priority').notNull().default(50),
    // PM feedback when story is reopened after failed validation
    pmFeedback: text('pm_feedback').array(),
    // Number of times PM validation has failed for this story
    validationFailures: integer('validation_failures').notNull().default(0),
    // Last time PM validated this story
    lastValidatedAt: timestamp('last_validated_at', { withTimezone: true }),
    completedAt: timestamp('completed_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    // Link to feature request if story was generated from one
    featureRequestId: uuid('feature_request_id').references(() => featureRequests.id, { onDelete: 'set null' }),
  },
  (table) => [
    index('stories_prd_id_idx').on(table.prdId),
    index('stories_story_id_idx').on(table.storyId),
    index('stories_status_idx').on(table.status),
    index('stories_priority_status_idx').on(table.status, table.priority),
    index('stories_feature_request_id_idx').on(table.featureRequestId),
    unique('stories_prd_story_id_unique').on(table.prdId, table.storyId),
  ]
);

export type Story = typeof stories.$inferSelect;
export type NewStory = typeof stories.$inferInsert;
