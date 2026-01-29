/**
 * System Health Events schema
 * Tracks health events and recovery actions for monitoring
 */

import { pgTable, uuid, timestamp, pgEnum, index, jsonb } from 'drizzle-orm/pg-core';
import { runs } from './runs.js';
import { projects } from './projects.js';
import { organizations } from './organizations.js';

/**
 * Health event type enum
 */
export const healthEventTypeEnum = pgEnum('health_event_type', [
  'stuck_run_detected',
  'recovery_attempted',
  'recovery_succeeded',
  'recovery_failed',
  'orphan_pod_cleaned',
  'worker_stalled',
  'queue_backed_up',
  // Orchestration events
  'orchestrator_started',
  'orchestrator_stopped',
  'story_reopened',
  'priority_changed',
  'agent_assigned',
  'work_picked',
  'stale_run_count_fixed',
  // Auto-remediation events
  'auto_remediation_succeeded',
  'auto_remediation_failed',
  'projects_auto_paused',
  // Feature request events
  'feature_request_created',
  'feature_request_processing',
  'feature_request_completed',
  'feature_request_failed',
  'github_issue_synced',
  'github_issue_closed',
  'mini_prd_generated',
  // PM Agent Monitor events
  'pm_health_check_healthy',
  'pm_health_check_warning',
  'pm_health_check_critical',
  'pm_remediation_succeeded',
  'pm_remediation_failed',
]);

/**
 * System Health Events table
 * Stores health monitoring events and recovery actions
 */
export const systemHealthEvents = pgTable(
  'system_health_events',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    eventType: healthEventTypeEnum('event_type').notNull(),
    runId: uuid('run_id').references(() => runs.id, { onDelete: 'set null' }),
    projectId: uuid('project_id').references(() => projects.id, { onDelete: 'set null' }),
    orgId: uuid('org_id').references(() => organizations.id, { onDelete: 'set null' }),
    details: jsonb('details'), // Event-specific details (e.g., error messages, recovery info)
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('system_health_events_event_type_idx').on(table.eventType),
    index('system_health_events_run_id_idx').on(table.runId),
    index('system_health_events_project_id_idx').on(table.projectId),
    index('system_health_events_created_at_idx').on(table.createdAt),
  ]
);

export type SystemHealthEvent = typeof systemHealthEvents.$inferSelect;
export type NewSystemHealthEvent = typeof systemHealthEvents.$inferInsert;
export type HealthEventType = (typeof healthEventTypeEnum.enumValues)[number];
