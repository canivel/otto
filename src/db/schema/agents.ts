/**
 * Agent schema
 * Represents specialized AI agents in an organization's agent pool
 */

import {
  pgTable,
  uuid,
  varchar,
  text,
  timestamp,
  pgEnum,
  index,
  jsonb,
} from 'drizzle-orm/pg-core';
import { organizations } from './organizations.js';

/**
 * Agent type enum - the specialization of the agent
 */
export const agentTypeEnum = pgEnum('agent_type', [
  'product_manager',
  'frontend_developer',
  'backend_developer',
  'devops_engineer',
  'security_specialist',
  'marketing_designer',
  'data_engineer',
  'qa_engineer',
  'architect',
  'infrastructure_engineer',
]);

/**
 * Agent LLM provider enum
 */
export const agentLlmProviderEnum = pgEnum('agent_llm_provider', ['claude', 'openai']);

/**
 * Agent status enum
 */
export const agentStatusEnum = pgEnum('agent_status', ['active', 'inactive', 'archived']);

/**
 * Agents table
 * Organization-level pool of specialized AI agents
 */
export const agents = pgTable(
  'agents',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    orgId: uuid('org_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    name: varchar('name', { length: 255 }).notNull(),
    type: agentTypeEnum('type').notNull(),
    description: text('description'),
    llmProvider: agentLlmProviderEnum('llm_provider').notNull().default('claude'),
    systemPrompt: text('system_prompt'),
    capabilities: text('capabilities').array(), // e.g., ['react', 'typescript', 'testing']
    status: agentStatusEnum('status').notNull().default('active'),
    config: jsonb('config'), // Model params like temperature, max_tokens, etc.
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('agents_org_id_idx').on(table.orgId),
    index('agents_type_idx').on(table.type),
    index('agents_status_idx').on(table.status),
  ]
);

export type Agent = typeof agents.$inferSelect;
export type NewAgent = typeof agents.$inferInsert;
export type AgentType = (typeof agentTypeEnum.enumValues)[number];
export type AgentLlmProvider = (typeof agentLlmProviderEnum.enumValues)[number];
export type AgentStatus = (typeof agentStatusEnum.enumValues)[number];
