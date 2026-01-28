/**
 * Deployment Environments schema
 * Environment definitions (Dev/Staging/Prod) for project deployments
 */

import {
  pgTable,
  pgEnum,
  uuid,
  varchar,
  timestamp,
  boolean,
  jsonb,
  integer,
  unique,
} from 'drizzle-orm/pg-core';
import { projectDeployments } from './projectDeployments.js';

/**
 * Environment type enum
 */
export const environmentTypeEnum = pgEnum('environment_type', [
  'development',
  'staging',
  'production',
]);

/**
 * Deployment environments table
 * Stores environment configurations per project deployment
 */
export const deploymentEnvironments = pgTable(
  'deployment_environments',
  {
    /** Unique identifier */
    id: uuid('id').primaryKey().defaultRandom(),

    /** Project deployment this environment belongs to */
    deploymentId: uuid('deployment_id')
      .notNull()
      .references(() => projectDeployments.id, { onDelete: 'cascade' }),

    /** Environment type (development, staging, production) */
    type: environmentTypeEnum('type').notNull(),

    /** User-friendly name for this environment */
    name: varchar('name', { length: 100 }).notNull(),

    /** Live URL of the deployed environment */
    url: varchar('url', { length: 2048 }),

    /** Git branch associated with this environment */
    branch: varchar('branch', { length: 255 }),

    /** Provider-specific environment configuration */
    config: jsonb('config').notNull().default({}),

    /** External ID from provider (e.g., Vercel project ID) */
    externalId: varchar('external_id', { length: 255 }),

    /** External project ID from provider */
    externalProjectId: varchar('external_project_id', { length: 255 }),

    /** Display order in UI */
    displayOrder: integer('display_order').notNull().default(0),

    /** Is this environment active */
    isActive: boolean('is_active').notNull().default(true),

    /** Creation timestamp */
    createdAt: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow(),

    /** Last update timestamp */
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [unique().on(table.deploymentId, table.type)]
);

/**
 * Type for a deployment environment record
 */
export type DeploymentEnvironment = typeof deploymentEnvironments.$inferSelect;

/**
 * Type for inserting a new deployment environment
 */
export type NewDeploymentEnvironment = typeof deploymentEnvironments.$inferInsert;

/**
 * Environment type string union
 */
export type EnvironmentType = (typeof environmentTypeEnum.enumValues)[number];
