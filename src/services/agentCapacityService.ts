/**
 * Agent Capacity Service
 *
 * Tracks agent workload and availability for the autonomous orchestration system.
 * Manages which agents are available to take on new work.
 */

import { eq, and, inArray, sql, count } from 'drizzle-orm';
import { getDb } from '../db/index.js';
import {
  agents,
  agentWorkAssignments,
  runs,
  projectAgents,
  type Agent,
  type AgentWorkAssignment,
} from '../db/schema/index.js';
import { logHealthEvent } from './healthMonitorService.js';
import { logger } from '../utils/logger.js';

/**
 * Agent capacity info
 */
export interface AgentCapacity {
  agentId: string;
  agentType: string;
  agentName: string;
  currentActive: number;
  maxConcurrent: number;
  isAvailable: boolean;
  lastAssignedAt: Date | null;
}

/**
 * Workload summary for an organization
 */
export interface WorkloadSummary {
  totalAgents: number;
  activeAgents: number;
  idleAgents: number;
  totalActiveRuns: number;
  agentsByType: Map<string, { total: number; active: number }>;
}

/**
 * Get capacity info for a specific agent
 */
export async function getAgentCapacity(agentId: string): Promise<AgentCapacity | null> {
  const db = getDb();

  // Get agent info
  const agentResult = await db
    .select()
    .from(agents)
    .where(eq(agents.id, agentId))
    .limit(1);

  const agent = agentResult[0];
  if (!agent) {
    return null;
  }

  // Count active assignments
  const activeAssignments = await db
    .select({ count: count() })
    .from(agentWorkAssignments)
    .where(
      and(
        eq(agentWorkAssignments.agentId, agentId),
        inArray(agentWorkAssignments.status, ['assigned', 'working'])
      )
    );

  const currentActive = Number(activeAssignments[0]?.count ?? 0);

  // Get last assignment time
  const lastAssignment = await db
    .select({ assignedAt: agentWorkAssignments.assignedAt })
    .from(agentWorkAssignments)
    .where(eq(agentWorkAssignments.agentId, agentId))
    .orderBy(sql`${agentWorkAssignments.assignedAt} DESC`)
    .limit(1);

  // For now, assume each agent can handle 1 concurrent task
  const maxConcurrent = 1;

  return {
    agentId: agent.id,
    agentType: agent.type,
    agentName: agent.name,
    currentActive,
    maxConcurrent,
    isAvailable: currentActive < maxConcurrent && agent.status === 'active',
    lastAssignedAt: lastAssignment[0]?.assignedAt ?? null,
  };
}

/**
 * Get all available agents for a project
 * Returns agents that are assigned to the project and have capacity
 */
export async function getAvailableAgents(
  projectId: string,
  requiredType?: string
): Promise<Agent[]> {
  const db = getDb();

  // Get agents assigned to this project that are active
  const projectAgentResults = await db
    .select({ agent: agents })
    .from(projectAgents)
    .innerJoin(agents, eq(projectAgents.agentId, agents.id))
    .where(
      and(
        eq(projectAgents.projectId, projectId),
        eq(projectAgents.isActive, true),
        eq(agents.status, 'active')
      )
    );

  const availableAgents: Agent[] = [];

  for (const result of projectAgentResults) {
    // Check if this agent has capacity
    const capacity = await getAgentCapacity(result.agent.id);
    if (capacity && capacity.isAvailable) {
      // Filter by type if required
      if (!requiredType || result.agent.type === requiredType) {
        availableAgents.push(result.agent);
      }
    }
  }

  return availableAgents;
}

/**
 * Get workload summary for an organization
 */
export async function getWorkloadSummary(orgId: string): Promise<WorkloadSummary> {
  const db = getDb();

  // Get all agents in the org
  const allAgents = await db
    .select()
    .from(agents)
    .where(eq(agents.orgId, orgId));

  // Get active assignments count per agent
  const activeAssignments = await db
    .select({
      agentId: agentWorkAssignments.agentId,
      count: count(),
    })
    .from(agentWorkAssignments)
    .innerJoin(agents, eq(agentWorkAssignments.agentId, agents.id))
    .where(
      and(
        eq(agents.orgId, orgId),
        inArray(agentWorkAssignments.status, ['assigned', 'working'])
      )
    )
    .groupBy(agentWorkAssignments.agentId);

  // Build assignment map
  const assignmentMap = new Map<string, number>();
  for (const assignment of activeAssignments) {
    assignmentMap.set(assignment.agentId, Number(assignment.count));
  }

  // Calculate summaries
  let activeAgents = 0;
  let totalActiveRuns = 0;
  const agentsByType = new Map<string, { total: number; active: number }>();

  for (const agent of allAgents) {
    const activeCount = assignmentMap.get(agent.id) ?? 0;

    // Count by type
    const typeStats = agentsByType.get(agent.type) ?? { total: 0, active: 0 };
    typeStats.total++;
    if (activeCount > 0) {
      typeStats.active++;
      activeAgents++;
      totalActiveRuns += activeCount;
    }
    agentsByType.set(agent.type, typeStats);
  }

  return {
    totalAgents: allAgents.length,
    activeAgents,
    idleAgents: allAgents.length - activeAgents,
    totalActiveRuns,
    agentsByType,
  };
}

/**
 * Claim a story for an agent
 * Creates a work assignment record
 */
export async function claimStoryForAgent(
  agentId: string,
  projectId: string,
  storyId: string,
  runId: string
): Promise<AgentWorkAssignment> {
  const db = getDb();

  const insertResult = await db
    .insert(agentWorkAssignments)
    .values({
      agentId,
      projectId,
      storyId,
      runId,
      status: 'assigned',
    })
    .returning();

  const assignment = insertResult[0];
  if (!assignment) {
    throw new Error('Failed to create work assignment');
  }

  await logHealthEvent('agent_assigned', {
    agentId,
    projectId,
    storyId,
    runId,
  });

  logger.info('[AgentCapacity] Story claimed for agent', {
    agentId,
    storyId,
    runId,
  });

  return assignment;
}

/**
 * Mark an agent as working on their assignment
 */
export async function markAgentWorking(runId: string): Promise<void> {
  const db = getDb();

  await db
    .update(agentWorkAssignments)
    .set({
      status: 'working',
      startedAt: new Date(),
    })
    .where(eq(agentWorkAssignments.runId, runId));
}

/**
 * Release an agent from their current work
 */
export async function releaseAgent(
  runId: string,
  status: 'completed' | 'failed'
): Promise<void> {
  const db = getDb();

  await db
    .update(agentWorkAssignments)
    .set({
      status,
      completedAt: new Date(),
    })
    .where(eq(agentWorkAssignments.runId, runId));

  logger.info('[AgentCapacity] Agent released', {
    runId,
    status,
  });
}

/**
 * Get current assignments for an agent
 */
export async function getAgentAssignments(
  agentId: string
): Promise<AgentWorkAssignment[]> {
  const db = getDb();

  return db
    .select()
    .from(agentWorkAssignments)
    .where(
      and(
        eq(agentWorkAssignments.agentId, agentId),
        inArray(agentWorkAssignments.status, ['assigned', 'working'])
      )
    );
}

/**
 * Get all active work across the system
 */
export async function getAllActiveWork(): Promise<
  Array<{
    assignment: AgentWorkAssignment;
    agent: Agent;
    runStatus: string;
  }>
> {
  const db = getDb();

  const results = await db
    .select({
      assignment: agentWorkAssignments,
      agent: agents,
      runStatus: runs.status,
    })
    .from(agentWorkAssignments)
    .innerJoin(agents, eq(agentWorkAssignments.agentId, agents.id))
    .leftJoin(runs, eq(agentWorkAssignments.runId, runs.id))
    .where(inArray(agentWorkAssignments.status, ['assigned', 'working']));

  return results.map((r) => ({
    assignment: r.assignment,
    agent: r.agent,
    runStatus: r.runStatus ?? 'unknown',
  }));
}

/**
 * Get active agent assignments for a specific project
 * Returns which agents are currently working on which stories
 */
export async function getActiveAssignmentsForProject(
  projectId: string
): Promise<
  Array<{
    agentId: string;
    agentName: string;
    agentType: string;
    storyId: string | null;
    runId: string | null;
    status: string;
    startedAt: Date | null;
  }>
> {
  const db = getDb();

  const results = await db
    .select({
      agentId: agents.id,
      agentName: agents.name,
      agentType: agents.type,
      storyId: agentWorkAssignments.storyId,
      runId: agentWorkAssignments.runId,
      status: agentWorkAssignments.status,
      startedAt: agentWorkAssignments.startedAt,
    })
    .from(agentWorkAssignments)
    .innerJoin(agents, eq(agentWorkAssignments.agentId, agents.id))
    .where(
      and(
        eq(agentWorkAssignments.projectId, projectId),
        inArray(agentWorkAssignments.status, ['assigned', 'working'])
      )
    )
    .orderBy(sql`${agentWorkAssignments.startedAt} DESC NULLS LAST`);

  return results;
}

/**
 * Clean up stale assignments
 * Assignments without a running/pending run should be marked as failed
 */
export async function cleanupStaleAssignments(): Promise<number> {
  const db = getDb();

  // Find assignments where the run is completed or failed
  const staleAssignments = await db
    .select({ assignmentId: agentWorkAssignments.id })
    .from(agentWorkAssignments)
    .innerJoin(runs, eq(agentWorkAssignments.runId, runs.id))
    .where(
      and(
        inArray(agentWorkAssignments.status, ['assigned', 'working']),
        inArray(runs.status, ['success', 'failed', 'cancelled'])
      )
    );

  if (staleAssignments.length === 0) {
    return 0;
  }

  const staleIds = staleAssignments.map((s) => s.assignmentId);

  await db
    .update(agentWorkAssignments)
    .set({
      status: 'completed',
      completedAt: new Date(),
    })
    .where(inArray(agentWorkAssignments.id, staleIds));

  logger.info('[AgentCapacity] Cleaned up stale assignments', {
    count: staleIds.length,
  });

  return staleIds.length;
}
