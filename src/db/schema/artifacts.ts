/**
 * Artifact schema
 * Represents files and artifacts created during agent runs
 */

import { pgTable, uuid, varchar, text, integer, timestamp, index } from 'drizzle-orm/pg-core';
import { runs } from './runs.js';
import { projects } from './projects.js';

/**
 * Artifacts table
 * Stores references to files created by agent runs
 */
export const artifacts = pgTable(
  'artifacts',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    runId: uuid('run_id')
      .notNull()
      .references(() => runs.id, { onDelete: 'cascade' }),
    projectId: uuid('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    path: varchar('path', { length: 2048 }).notNull(), // File path relative to project root
    contentType: varchar('content_type', { length: 255 }).notNull(), // MIME type
    size: integer('size').notNull(), // File size in bytes
    storageUrl: text('storage_url').notNull(), // URL or path to stored artifact
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('artifacts_run_id_idx').on(table.runId),
    index('artifacts_project_id_idx').on(table.projectId),
    index('artifacts_path_idx').on(table.path),
  ]
);

export type Artifact = typeof artifacts.$inferSelect;
export type NewArtifact = typeof artifacts.$inferInsert;
