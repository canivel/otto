/**
 * Project Agents schema
 * Represents the assignment of agents from the org pool to specific projects
 */

import {
  pgTable,
  uuid,
  timestamp,
  pgEnum,
  index,
  boolean,
  unique,
} from 'drizzle-orm/pg-core';
import { projects } from './projects.js';
import { agents } from './agents.js';

/**
 * Agent role enum - the role of the agent within the project
 */
export const agentRoleEnum = pgEnum('agent_role', [
  'lead', // Primary decision maker for this type
  'primary', // Main worker for this type
  'secondary', // Backup or additional capacity
  'reviewer', // Reviews output but doesn't produce
]);

/**
 * Project Agents table
 * Links agents from the organization pool to specific projects
 */
export const projectAgents = pgTable(
  'project_agents',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    projectId: uuid('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    agentId: uuid('agent_id')
      .notNull()
      .references(() => agents.id, { onDelete: 'cascade' }),
    role: agentRoleEnum('role').notNull().default('primary'),
    isActive: boolean('is_active').notNull().default(true),
    assignedAt: timestamp('assigned_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('project_agents_project_id_idx').on(table.projectId),
    index('project_agents_agent_id_idx').on(table.agentId),
    unique('project_agents_project_agent_unique').on(table.projectId, table.agentId),
  ]
);

export type ProjectAgent = typeof projectAgents.$inferSelect;
export type NewProjectAgent = typeof projectAgents.$inferInsert;
export type AgentRole = (typeof agentRoleEnum.enumValues)[number];
