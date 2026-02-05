/**
 * Agent Type Skills schema
 * Maps agent types to their default skill sets
 */

import {
  pgTable,
  uuid,
  varchar,
  integer,
  index,
  unique,
} from 'drizzle-orm/pg-core';
import { agentTypeEnum } from './agents.js';

/**
 * Agent type to skill mapping table
 * Defines which skills are available by default for each agent type
 */
export const agentTypeSkills = pgTable(
  'agent_type_skills',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    agentType: agentTypeEnum('agent_type').notNull(),
    skillName: varchar('skill_name', { length: 255 }).notNull(),
    priority: integer('priority').notNull().default(0),
  },
  (table) => [
    index('agent_type_skills_agent_type_idx').on(table.agentType),
    index('agent_type_skills_skill_name_idx').on(table.skillName),
    unique('agent_type_skills_unique').on(table.agentType, table.skillName),
  ]
);

export type AgentTypeSkill = typeof agentTypeSkills.$inferSelect;
export type NewAgentTypeSkill = typeof agentTypeSkills.$inferInsert;
