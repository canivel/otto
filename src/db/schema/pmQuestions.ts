/**
 * PM Questions schema
 * Questions raised by PM agent during PRD analysis that require user input
 */

import {
  pgTable,
  uuid,
  varchar,
  text,
  boolean,
  integer,
  timestamp,
  index,
  pgEnum,
} from 'drizzle-orm/pg-core';
import { projects } from './projects.js';
import { prds } from './prds.js';
import { stories } from './stories.js';

/**
 * Question type enum
 */
export const questionTypeEnum = pgEnum('question_type', [
  'secret',
  'config',
  'clarification',
  'approval',
]);

/**
 * Question status enum
 */
export const questionStatusEnum = pgEnum('question_status', [
  'pending',
  'answered',
  'skipped',
  'auto_resolved',
]);

/**
 * PM Questions table
 */
export const pmQuestions = pgTable(
  'pm_questions',
  {
    /** Unique identifier */
    id: uuid('id').primaryKey().defaultRandom(),

    /** Project this question belongs to */
    projectId: uuid('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),

    /** PRD this question relates to (nullable for project-level questions) */
    prdId: uuid('prd_id').references(() => prds.id, { onDelete: 'cascade' }),

    /** Story this question relates to (nullable) */
    storyId: uuid('story_id').references(() => stories.id, { onDelete: 'cascade' }),

    /** The question text */
    question: text('question').notNull(),

    /** Type of question */
    questionType: questionTypeEnum('question_type').notNull().default('clarification'),

    /** Context explaining why PM is asking this */
    context: text('context'),

    /** If questionType is 'secret', the env var key name */
    secretKey: varchar('secret_key', { length: 255 }),

    /** User's answer (encrypted if secret type) */
    answer: text('answer'),

    /** Encryption IV for secret answers */
    answerEncryptionIv: varchar('answer_encryption_iv', { length: 32 }),

    /** Encryption tag for secret answers */
    answerEncryptionTag: varchar('answer_encryption_tag', { length: 32 }),

    /** Status of the question */
    status: questionStatusEnum('status').notNull().default('pending'),

    /** Whether this question blocks execution */
    isBlocking: boolean('is_blocking').notNull().default(false),

    /** Priority 0-100 (higher = more urgent) */
    priority: integer('priority').notNull().default(50),

    /** Who created this question */
    createdBy: varchar('created_by', { length: 50 }).notNull().default('pm_agent'),

    /** When the question was answered */
    answeredAt: timestamp('answered_at', { withTimezone: true }),

    /** Creation timestamp */
    createdAt: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow(),

    /** Last update timestamp */
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index('pm_questions_project_status_idx').on(table.projectId, table.status),
    index('pm_questions_prd_id_idx').on(table.prdId),
    index('pm_questions_story_id_idx').on(table.storyId),
  ]
);

/** Type for a PM question record */
export type PmQuestion = typeof pmQuestions.$inferSelect;

/** Type for inserting a new PM question */
export type NewPmQuestion = typeof pmQuestions.$inferInsert;
