/**
 * Agent Work Assignments schema
 * Tracks which agents are assigned to which work items (stories/runs)
 */

import {
  pgTable,
  uuid,
  varchar,
  timestamp,
  index,
} from 'drizzle-orm/pg-core';
import { agents } from './agents.js';
import { projects } from './projects.js';
import { stories } from './stories.js';
import { runs } from './runs.js';

/**
 * Assignment status values
 */
export const ASSIGNMENT_STATUS = {
  ASSIGNED: 'assigned',     // Agent has been assigned but hasn't started
  WORKING: 'working',       // Agent is actively working on the task
  COMPLETED: 'completed',   // Agent completed the work successfully
  FAILED: 'failed',         // Agent failed to complete the work
  CANCELLED: 'cancelled',   // Assignment was cancelled
} as const;

export type AssignmentStatus = typeof ASSIGNMENT_STATUS[keyof typeof ASSIGNMENT_STATUS];

/**
 * Agent Work Assignments table
 * Tracks agent-to-work mappings for capacity tracking and work distribution
 */
export const agentWorkAssignments = pgTable(
  'agent_work_assignments',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    agentId: uuid('agent_id')
      .notNull()
      .references(() => agents.id, { onDelete: 'cascade' }),
    projectId: uuid('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    storyId: uuid('story_id')
      .references(() => stories.id, { onDelete: 'set null' }),
    runId: uuid('run_id')
      .references(() => runs.id, { onDelete: 'set null' }),
    status: varchar('status', { length: 20 }).notNull().default('assigned'),
    assignedAt: timestamp('assigned_at', { withTimezone: true }).notNull().defaultNow(),
    startedAt: timestamp('started_at', { withTimezone: true }),
    completedAt: timestamp('completed_at', { withTimezone: true }),
  },
  (table) => [
    index('agent_work_assignments_agent_idx').on(table.agentId, table.status),
    index('agent_work_assignments_project_idx').on(table.projectId),
    index('agent_work_assignments_run_idx').on(table.runId),
    index('agent_work_assignments_story_idx').on(table.storyId),
  ]
);

export type AgentWorkAssignment = typeof agentWorkAssignments.$inferSelect;
export type NewAgentWorkAssignment = typeof agentWorkAssignments.$inferInsert;
