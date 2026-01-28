/**
 * Project Deployments schema
 * Project-level deployment configuration
 */

import {
  pgTable,
  pgEnum,
  uuid,
  varchar,
  timestamp,
  boolean,
  jsonb,
} from 'drizzle-orm/pg-core';
import { projects } from './projects.js';
import { deploymentProviders } from './deploymentProviders.js';

/**
 * Project type classification enum
 */
export const projectTypeEnum = pgEnum('project_type', [
  'frontend',
  'backend',
  'fullstack',
  'static',
  'api',
]);

/**
 * Infrastructure as Code tool enum
 */
export const iacToolEnum = pgEnum('iac_tool', ['terraform', 'pulumi', 'none']);

/**
 * Project deployments table
 * Stores deployment configuration for each project
 */
export const projectDeployments = pgTable('project_deployments', {
  /** Unique identifier */
  id: uuid('id').primaryKey().defaultRandom(),

  /** Project this deployment config belongs to */
  projectId: uuid('project_id')
    .notNull()
    .unique()
    .references(() => projects.id, { onDelete: 'cascade' }),

  /** Provider to use for deployments (can be null if not configured) */
  providerId: uuid('provider_id').references(() => deploymentProviders.id, {
    onDelete: 'set null',
  }),

  /** Detected/specified project type */
  projectType: projectTypeEnum('project_type').notNull(),

  /** Detected frameworks (e.g., ['react', 'next.js', 'tailwind']) */
  detectedFrameworks: jsonb('detected_frameworks').notNull().default([]),

  /** Infrastructure as Code tool to use */
  iacTool: iacToolEnum('iac_tool').notNull().default('none'),

  /** Auto-deploy when code is merged */
  autoDeployOnMerge: boolean('auto_deploy_on_merge').notNull().default(true),

  /** Enable preview deployments for branches/PRs */
  previewEnvironments: boolean('preview_environments').notNull().default(true),

  /** Build command (e.g., 'npm run build') */
  buildCommand: varchar('build_command', { length: 500 }),

  /** Output directory (e.g., 'dist', '.next', 'build') */
  outputDirectory: varchar('output_directory', { length: 255 }),

  /** Install command (e.g., 'npm install') */
  installCommand: varchar('install_command', { length: 500 }),

  /** Root directory (for monorepos) */
  rootDirectory: varchar('root_directory', { length: 255 }),

  /** Additional provider-specific configuration */
  config: jsonb('config').notNull().default({}),

  /** Creation timestamp */
  createdAt: timestamp('created_at', { withTimezone: true })
    .notNull()
    .defaultNow(),

  /** Last update timestamp */
  updatedAt: timestamp('updated_at', { withTimezone: true })
    .notNull()
    .defaultNow(),
});

/**
 * Type for a project deployment record
 */
export type ProjectDeployment = typeof projectDeployments.$inferSelect;

/**
 * Type for inserting a new project deployment
 */
export type NewProjectDeployment = typeof projectDeployments.$inferInsert;

/**
 * Project type string union
 */
export type ProjectType = (typeof projectTypeEnum.enumValues)[number];

/**
 * IaC tool string union
 */
export type IacTool = (typeof iacToolEnum.enumValues)[number];
