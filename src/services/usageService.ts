/**
 * Usage service
 * Handles usage tracking, recording, and billing integration
 */

import { eq, and, gte, lte, sql, desc } from 'drizzle-orm';
import { getDb } from '../db/index.js';
import {
  usageRecords,
  runs,
  organizations,
  projects,
  type UsageRecord,
  type NewUsageRecord,
} from '../db/schema/index.js';
import { createUsageRecord as createStripeUsageRecord, getStripeClient } from './stripeService.js';

/**
 * Token pricing configuration (per 1000 tokens)
 * Based on typical LLM API pricing
 */
const PRICING = {
  claude: {
    inputPerK: 0.003, // $3 per 1M input tokens = $0.003 per 1K
    outputPerK: 0.015, // $15 per 1M output tokens = $0.015 per 1K
    // Blended average assuming ~30% output tokens
    averagePerK: 0.0066,
  },
  openai: {
    inputPerK: 0.005, // $5 per 1M input tokens
    outputPerK: 0.015, // $15 per 1M output tokens
    averagePerK: 0.008,
  },
} as const;

/**
 * Stripe meter event name for token usage
 */
const STRIPE_METER_EVENT_NAME = 'otto_tokens_used';

/**
 * Calculate estimated cost for token usage
 *
 * @param tokensUsed - Number of tokens used
 * @param agent - Agent type ('claude' | 'openai')
 * @returns Estimated cost in dollars
 */
export function calculateCost(tokensUsed: number, agent: string): number {
  const pricing = agent === 'claude' ? PRICING.claude : PRICING.openai;
  return (tokensUsed / 1000) * pricing.averagePerK;
}

/**
 * Record usage for a completed run
 *
 * @param runId - Run ID
 * @param tokensUsed - Number of tokens used
 * @param agent - Agent type
 * @returns The created usage record
 */
export async function recordUsage(
  runId: string,
  tokensUsed: number,
  agent: string
): Promise<UsageRecord> {
  const db = getDb();

  // Get run to find orgId
  const runResult = await db
    .select({
      id: runs.id,
      projectId: runs.projectId,
    })
    .from(runs)
    .where(eq(runs.id, runId))
    .limit(1);

  const run = runResult[0];
  if (!run) {
    throw new Error(`Run not found: ${runId}`);
  }

  // Get project to find orgId
  const projectResult = await db
    .select({
      orgId: projects.orgId,
    })
    .from(projects)
    .where(eq(projects.id, run.projectId))
    .limit(1);

  const project = projectResult[0];
  if (!project) {
    throw new Error(`Project not found for run: ${runId}`);
  }

  // Calculate cost
  const cost = calculateCost(tokensUsed, agent);

  // Create usage record
  const newRecord: NewUsageRecord = {
    orgId: project.orgId,
    runId,
    tokensUsed,
    cost: cost.toFixed(4),
  };

  const result = await db.insert(usageRecords).values(newRecord).returning();
  return result[0]!;
}

/**
 * Report usage to Stripe for billing
 * Creates a meter event for the tokens used
 *
 * @param orgId - Organization ID
 * @param tokensUsed - Number of tokens used
 * @param runId - Optional run ID for deduplication
 * @returns True if successfully reported, false if Stripe is not configured
 */
export async function reportUsageToStripe(
  orgId: string,
  tokensUsed: number,
  runId?: string
): Promise<boolean> {
  const db = getDb();

  // Get organization's Stripe customer ID
  const orgResult = await db
    .select({
      stripeCustomerId: organizations.stripeCustomerId,
    })
    .from(organizations)
    .where(eq(organizations.id, orgId))
    .limit(1);

  const org = orgResult[0];
  if (!org?.stripeCustomerId) {
    // Organization doesn't have Stripe customer yet - skip billing
    console.warn(`[UsageService] No Stripe customer for org ${orgId}, skipping usage report`);
    return false;
  }

  try {
    // Check if Stripe is configured
    getStripeClient();

    const meterOptions: Parameters<typeof createStripeUsageRecord>[0] = {
      eventName: STRIPE_METER_EVENT_NAME,
      stripeCustomerId: org.stripeCustomerId,
      value: tokensUsed,
    };
    // Only add identifier if provided (for deduplication)
    if (runId) {
      meterOptions.identifier = runId;
    }

    await createStripeUsageRecord(meterOptions);

    return true;
  } catch (error) {
    // Log but don't fail - billing should not block operations
    console.error(`[UsageService] Failed to report usage to Stripe:`, error);
    return false;
  }
}

/**
 * Record usage and report to Stripe in one operation
 * This is the main function to call after run completion
 *
 * @param runId - Run ID
 * @param tokensUsed - Number of tokens used
 * @param agent - Agent type
 * @returns The created usage record
 */
export async function recordAndReportUsage(
  runId: string,
  tokensUsed: number,
  agent: string
): Promise<UsageRecord> {
  // Always record usage locally
  const usageRecord = await recordUsage(runId, tokensUsed, agent);

  // Report to Stripe (non-blocking for failures)
  await reportUsageToStripe(usageRecord.orgId, tokensUsed, runId);

  return usageRecord;
}

/**
 * Usage aggregation result
 */
export interface UsageAggregation {
  totalTokens: number;
  totalCost: number;
  recordCount: number;
}

/**
 * Get aggregated usage for an organization within a date range
 *
 * @param orgId - Organization ID
 * @param startDate - Start of the billing period
 * @param endDate - End of the billing period
 * @returns Aggregated usage data
 */
export async function getUsageAggregation(
  orgId: string,
  startDate: Date,
  endDate: Date
): Promise<UsageAggregation> {
  const db = getDb();

  const result = await db
    .select({
      totalTokens: sql<number>`COALESCE(SUM(${usageRecords.tokensUsed}), 0)::int`,
      totalCost: sql<number>`COALESCE(SUM(${usageRecords.cost}::numeric), 0)::float`,
      recordCount: sql<number>`COUNT(*)::int`,
    })
    .from(usageRecords)
    .where(
      and(
        eq(usageRecords.orgId, orgId),
        gte(usageRecords.recordedAt, startDate),
        lte(usageRecords.recordedAt, endDate)
      )
    );

  const row = result[0];
  return {
    totalTokens: row?.totalTokens ?? 0,
    totalCost: row?.totalCost ?? 0,
    recordCount: row?.recordCount ?? 0,
  };
}

/**
 * Options for listing usage records
 */
export interface ListUsageOptions {
  startDate?: Date;
  endDate?: Date;
  limit?: number;
  offset?: number;
}

/**
 * Usage record with run details
 */
export interface UsageRecordWithDetails {
  id: string;
  runId: string;
  tokensUsed: number;
  cost: string;
  recordedAt: Date;
}

/**
 * List usage response
 */
export interface ListUsageResponse {
  records: UsageRecordWithDetails[];
  total: number;
  aggregation: UsageAggregation;
}

/**
 * List detailed usage records for an organization
 *
 * @param orgId - Organization ID
 * @param options - Filtering and pagination options
 * @returns List of usage records with aggregation
 */
export async function listUsageRecords(
  orgId: string,
  options: ListUsageOptions = {}
): Promise<ListUsageResponse> {
  const db = getDb();
  const { startDate, endDate, limit = 50, offset = 0 } = options;

  // Build conditions
  const conditions = [eq(usageRecords.orgId, orgId)];
  if (startDate) {
    conditions.push(gte(usageRecords.recordedAt, startDate));
  }
  if (endDate) {
    conditions.push(lte(usageRecords.recordedAt, endDate));
  }

  // Get records with pagination
  const records = await db
    .select({
      id: usageRecords.id,
      runId: usageRecords.runId,
      tokensUsed: usageRecords.tokensUsed,
      cost: usageRecords.cost,
      recordedAt: usageRecords.recordedAt,
    })
    .from(usageRecords)
    .where(and(...conditions))
    .orderBy(desc(usageRecords.recordedAt))
    .limit(limit)
    .offset(offset);

  // Get total count
  const countResult = await db
    .select({ count: sql<number>`COUNT(*)::int` })
    .from(usageRecords)
    .where(and(...conditions));

  const total = countResult[0]?.count ?? 0;

  // Get aggregation for the filtered period
  const aggregationStartDate = startDate ?? new Date(0);
  const aggregationEndDate = endDate ?? new Date();
  const aggregation = await getUsageAggregation(orgId, aggregationStartDate, aggregationEndDate);

  return {
    records: records.map((r) => ({
      id: r.id,
      runId: r.runId,
      tokensUsed: r.tokensUsed,
      cost: r.cost,
      recordedAt: r.recordedAt,
    })),
    total,
    aggregation,
  };
}

/**
 * Get usage for a specific run
 *
 * @param runId - Run ID
 * @returns Usage record or null if not found
 */
export async function getUsageByRunId(runId: string): Promise<UsageRecord | null> {
  const db = getDb();

  const result = await db
    .select()
    .from(usageRecords)
    .where(eq(usageRecords.runId, runId))
    .limit(1);

  return result[0] ?? null;
}
