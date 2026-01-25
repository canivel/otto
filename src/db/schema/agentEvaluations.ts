/**
 * Agent Evaluations schema
 * Represents PM agent evaluations of completed runs
 */

import {
  pgTable,
  uuid,
  text,
  timestamp,
  pgEnum,
  index,
  jsonb,
  integer,
  boolean,
} from 'drizzle-orm/pg-core';
import { agents } from './agents.js';
import { runs } from './runs.js';
import { stories } from './stories.js';

/**
 * Evaluation outcome enum
 */
export const evaluationOutcomeEnum = pgEnum('evaluation_outcome', [
  'approved', // Run meets acceptance criteria
  'needs_revision', // Minor issues, can be fixed with feedback
  'rejected', // Significant issues, needs complete redo
  'blocked', // Cannot evaluate due to external factors
]);

/**
 * Agent Evaluations table
 * Stores PM agent evaluations of completed runs
 */
export const agentEvaluations = pgTable(
  'agent_evaluations',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    evaluatorAgentId: uuid('evaluator_agent_id')
      .notNull()
      .references(() => agents.id, { onDelete: 'cascade' }),
    runId: uuid('run_id')
      .notNull()
      .references(() => runs.id, { onDelete: 'cascade' }),
    storyId: uuid('story_id').references(() => stories.id, { onDelete: 'set null' }),
    outcome: evaluationOutcomeEnum('outcome').notNull(),
    overallScore: integer('overall_score'), // 0-100
    scores: jsonb('scores'), // { codeQuality: 85, testCoverage: 70, acceptanceCriteriaMet: 90, ... }
    summary: text('summary'), // Brief summary of the evaluation
    strengths: text('strengths').array(), // What was done well
    improvements: text('improvements').array(), // Areas needing improvement
    recommendations: text('recommendations').array(), // Specific action items for next attempt
    triggeredRerun: boolean('triggered_rerun').notNull().default(false),
    rerunId: uuid('rerun_id').references(() => runs.id, { onDelete: 'set null' }), // If evaluation triggered a re-run
    rawResponse: jsonb('raw_response'), // Full LLM response for debugging
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('agent_evaluations_evaluator_agent_id_idx').on(table.evaluatorAgentId),
    index('agent_evaluations_run_id_idx').on(table.runId),
    index('agent_evaluations_story_id_idx').on(table.storyId),
    index('agent_evaluations_outcome_idx').on(table.outcome),
    index('agent_evaluations_created_at_idx').on(table.createdAt),
  ]
);

export type AgentEvaluation = typeof agentEvaluations.$inferSelect;
export type NewAgentEvaluation = typeof agentEvaluations.$inferInsert;
export type EvaluationOutcome = (typeof evaluationOutcomeEnum.enumValues)[number];
