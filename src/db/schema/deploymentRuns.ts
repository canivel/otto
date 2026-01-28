/**
 * Deployment Runs schema
 * Deployment history and logs
 */

import {
  pgTable,
  pgEnum,
  uuid,
  varchar,
  text,
  timestamp,
  integer,
  jsonb,
} from 'drizzle-orm/pg-core';
import { deploymentEnvironments } from './deploymentEnvironments.js';
import { runs } from './runs.js';

/**
 * Deployment status enum
 */
export const deploymentStatusEnum = pgEnum('deployment_status', [
  'pending',
  'building',
  'deploying',
  'succeeded',
  'failed',
  'cancelled',
  'rolled_back',
]);

/**
 * Deployment trigger enum
 */
export const deploymentTriggerEnum = pgEnum('deployment_trigger', [
  'auto_merge',
  'manual',
  'preview',
  'rollback',
]);

/**
 * Deployment runs table
 * Stores deployment history and logs
 */
export const deploymentRuns = pgTable('deployment_runs', {
  /** Unique identifier */
  id: uuid('id').primaryKey().defaultRandom(),

  /** Environment this deployment targets */
  environmentId: uuid('environment_id')
    .notNull()
    .references(() => deploymentEnvironments.id, { onDelete: 'cascade' }),

  /** Optional link to Otto run that triggered this deployment */
  runId: uuid('run_id').references(() => runs.id, { onDelete: 'set null' }),

  /** Deployment status */
  status: deploymentStatusEnum('status').notNull().default('pending'),

  /** What triggered this deployment */
  trigger: deploymentTriggerEnum('trigger').notNull(),

  /** Git commit SHA being deployed */
  commitSha: varchar('commit_sha', { length: 40 }),

  /** Git branch being deployed */
  branch: varchar('branch', { length: 255 }),

  /** Git commit message */
  commitMessage: text('commit_message'),

  /** Git commit author */
  commitAuthor: varchar('commit_author', { length: 255 }),

  /** Preview URL (for preview deployments) */
  previewUrl: varchar('preview_url', { length: 2048 }),

  /** Final deployment URL */
  deploymentUrl: varchar('deployment_url', { length: 2048 }),

  /** External deployment ID from provider */
  externalDeploymentId: varchar('external_deployment_id', { length: 255 }),

  /** Build logs */
  buildLogs: text('build_logs'),

  /** Deployment logs */
  deployLogs: text('deploy_logs'),

  /** Error message if failed */
  errorMessage: text('error_message'),

  /** Error code for categorization */
  errorCode: varchar('error_code', { length: 100 }),

  /** Duration in milliseconds */
  durationMs: integer('duration_ms'),

  /** When the deployment started */
  startedAt: timestamp('started_at', { withTimezone: true }),

  /** When the deployment completed */
  completedAt: timestamp('completed_at', { withTimezone: true }),

  /** Additional metadata */
  metadata: jsonb('metadata').notNull().default({}),

  /** Creation timestamp */
  createdAt: timestamp('created_at', { withTimezone: true })
    .notNull()
    .defaultNow(),
});

/**
 * Type for a deployment run record
 */
export type DeploymentRun = typeof deploymentRuns.$inferSelect;

/**
 * Type for inserting a new deployment run
 */
export type NewDeploymentRun = typeof deploymentRuns.$inferInsert;

/**
 * Deployment status string union
 */
export type DeploymentStatus = (typeof deploymentStatusEnum.enumValues)[number];

/**
 * Deployment trigger string union
 */
export type DeploymentTrigger = (typeof deploymentTriggerEnum.enumValues)[number];
