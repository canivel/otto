/**
 * System Warnings Service
 *
 * Aggregates all system warnings and issues that need attention.
 * The PM agent uses this to identify what needs to be fixed.
 *
 * Warning types:
 * - credential_expired: Claude credentials have expired
 * - credential_expiring: Credentials expiring within 24 hours
 * - stuck_runs: Runs stuck in pending/running state
 * - blocked_stories: Stories blocked after max validation failures
 * - orchestration_paused: Projects with paused orchestration
 * - no_agents_assigned: Projects without any agents
 * - github_access_denied: GitHub repo access issues
 */

import { eq, and, sql } from 'drizzle-orm';
import { getDb } from '../db/index.js';
import {
  projectOrchestration,
  projects,
  stories,
  prds,
  projectAgents,
  claudeCredentials,
} from '../db/schema/index.js';
import { getStuckRuns } from './healthMonitorService.js';
import { logger } from '../utils/logger.js';

/**
 * Warning severity levels
 */
export type WarningSeverity = 'critical' | 'warning' | 'info';

/**
 * Warning types
 */
export type WarningType =
  | 'credential_expired'
  | 'credential_expiring'
  | 'stuck_run'
  | 'blocked_story'
  | 'orchestration_paused'
  | 'no_agents_assigned'
  | 'github_access_denied'
  | 'project_stalled';

/**
 * A system warning with context and suggested action
 */
export interface SystemWarning {
  id: string;
  type: WarningType;
  severity: WarningSeverity;
  title: string;
  description: string;
  suggestedAction: string;
  affectedEntity: {
    type: 'org' | 'project' | 'run' | 'story';
    id: string;
    name?: string | undefined;
  };
  metadata: Record<string, unknown>;
  createdAt: Date;
}

/**
 * System warnings summary for an organization
 */
export interface SystemWarningsSummary {
  orgId: string;
  totalWarnings: number;
  criticalCount: number;
  warningCount: number;
  infoCount: number;
  warnings: SystemWarning[];
  lastCheckedAt: Date;
}

/**
 * Remediation action that can be taken
 */
export interface RemediationAction {
  warningId: string;
  warningType: WarningType;
  action: string;
  canAutoRemediate: boolean;
  remediationSteps: string[];
}

/**
 * Get all system warnings for an organization
 */
export async function getSystemWarnings(orgId: string): Promise<SystemWarningsSummary> {
  const warnings: SystemWarning[] = [];

  // Check all warning types in parallel
  const [
    credentialWarnings,
    stuckRunWarnings,
    blockedStoryWarnings,
    pausedOrchestratonWarnings,
    noAgentsWarnings,
    stalledProjectWarnings,
  ] = await Promise.all([
    checkCredentialWarnings(orgId),
    checkStuckRunWarnings(orgId),
    checkBlockedStoryWarnings(orgId),
    checkPausedOrchestrationWarnings(orgId),
    checkNoAgentsWarnings(orgId),
    checkStalledProjectWarnings(orgId),
  ]);

  warnings.push(
    ...credentialWarnings,
    ...stuckRunWarnings,
    ...blockedStoryWarnings,
    ...pausedOrchestratonWarnings,
    ...noAgentsWarnings,
    ...stalledProjectWarnings
  );

  // Sort by severity (critical first)
  const severityOrder: Record<WarningSeverity, number> = {
    critical: 0,
    warning: 1,
    info: 2,
  };
  warnings.sort((a, b) => severityOrder[a.severity] - severityOrder[b.severity]);

  return {
    orgId,
    totalWarnings: warnings.length,
    criticalCount: warnings.filter((w) => w.severity === 'critical').length,
    warningCount: warnings.filter((w) => w.severity === 'warning').length,
    infoCount: warnings.filter((w) => w.severity === 'info').length,
    warnings,
    lastCheckedAt: new Date(),
  };
}

/**
 * Check for credential-related warnings
 */
async function checkCredentialWarnings(orgId: string): Promise<SystemWarning[]> {
  const db = getDb();
  const warnings: SystemWarning[] = [];

  const result = await db
    .select({
      status: claudeCredentials.status,
      expiresAt: claudeCredentials.expiresAt,
    })
    .from(claudeCredentials)
    .where(eq(claudeCredentials.orgId, orgId))
    .limit(1);

  const cred = result[0];

  // No credentials at all
  if (!cred) {
    warnings.push({
      id: `cred-missing-${orgId}`,
      type: 'credential_expired',
      severity: 'critical',
      title: 'Claude Credentials Missing',
      description: 'No Claude credentials configured. Agent runs will fail.',
      suggestedAction: 'Upload Claude credentials in Settings → Claude Auth',
      affectedEntity: { type: 'org', id: orgId },
      metadata: {},
      createdAt: new Date(),
    });
    return warnings;
  }

  if (cred.expiresAt) {
    const now = Date.now();
    const expiresMs = cred.expiresAt.getTime();
    const msPerDay = 24 * 60 * 60 * 1000;
    const daysUntilExpiry = (expiresMs - now) / msPerDay;

    // Expired
    if (expiresMs < now) {
      warnings.push({
        id: `cred-expired-${orgId}`,
        type: 'credential_expired',
        severity: 'critical',
        title: 'Claude Credentials Expired',
        description: 'Claude credentials have expired. All agent runs will fail until refreshed.',
        suggestedAction: 'Upload fresh Claude credentials in Settings → Claude Auth',
        affectedEntity: { type: 'org', id: orgId },
        metadata: {
          expiredAt: cred.expiresAt,
          expiredDaysAgo: Math.abs(Math.floor(daysUntilExpiry)),
        },
        createdAt: new Date(),
      });
    }
    // Expiring within 24 hours
    else if (daysUntilExpiry <= 1) {
      warnings.push({
        id: `cred-expiring-${orgId}`,
        type: 'credential_expiring',
        severity: 'warning',
        title: 'Claude Credentials Expiring Soon',
        description: `Credentials expire in ${Math.ceil(daysUntilExpiry * 24)} hours. Refresh to avoid interruption.`,
        suggestedAction: 'Upload fresh credentials before they expire',
        affectedEntity: { type: 'org', id: orgId },
        metadata: {
          expiresAt: cred.expiresAt,
          hoursUntilExpiry: Math.ceil(daysUntilExpiry * 24),
        },
        createdAt: new Date(),
      });
    }
  }

  return warnings;
}

/**
 * Check for stuck run warnings
 */
async function checkStuckRunWarnings(orgId: string): Promise<SystemWarning[]> {
  const db = getDb();
  const warnings: SystemWarning[] = [];

  // Get stuck runs
  const stuckRuns = await getStuckRuns();

  // Filter to only this org's runs
  const orgProjects = await db
    .select({ id: projects.id, name: projects.name })
    .from(projects)
    .where(eq(projects.orgId, orgId));

  const projectMap = new Map(orgProjects.map((p) => [p.id, p.name]));
  const orgStuckRuns = stuckRuns.filter((sr) => projectMap.has(sr.run.projectId));

  for (const stuckRun of orgStuckRuns) {
    const severity: WarningSeverity = stuckRun.minutesStuck > 30 ? 'critical' : 'warning';

    warnings.push({
      id: `stuck-run-${stuckRun.run.id}`,
      type: 'stuck_run',
      severity,
      title: `Run Stuck (${stuckRun.reason.replace('_', ' ')})`,
      description: `Run has been stuck for ${stuckRun.minutesStuck} minutes due to ${stuckRun.reason}.`,
      suggestedAction: 'Auto-recovery will be attempted. If it persists, check agent logs.',
      affectedEntity: {
        type: 'run',
        id: stuckRun.run.id,
        ...(projectMap.get(stuckRun.run.projectId) && { name: projectMap.get(stuckRun.run.projectId) }),
      },
      metadata: {
        projectId: stuckRun.run.projectId,
        storyId: stuckRun.run.storyId,
        reason: stuckRun.reason,
        minutesStuck: stuckRun.minutesStuck,
        recoveryAttempts: stuckRun.run.recoveryAttempts ?? 0,
      },
      createdAt: new Date(),
    });
  }

  return warnings;
}

/**
 * Check for blocked story warnings
 */
async function checkBlockedStoryWarnings(orgId: string): Promise<SystemWarning[]> {
  const db = getDb();
  const warnings: SystemWarning[] = [];

  // Get blocked stories for this org's projects
  const blockedStories = await db
    .select({
      storyId: stories.id,
      storyTitle: stories.title,
      storyNumber: stories.storyId,
      validationFailures: stories.validationFailures,
      pmFeedback: stories.pmFeedback,
      projectId: prds.projectId,
      projectName: projects.name,
    })
    .from(stories)
    .innerJoin(prds, eq(stories.prdId, prds.id))
    .innerJoin(projects, eq(prds.projectId, projects.id))
    .where(
      and(eq(projects.orgId, orgId), eq(stories.status, 'blocked'))
    );

  for (const story of blockedStories) {
    warnings.push({
      id: `blocked-story-${story.storyId}`,
      type: 'blocked_story',
      severity: 'warning',
      title: `Story Blocked: ${story.storyNumber}`,
      description: `${story.storyTitle} has failed PM validation ${story.validationFailures} times.`,
      suggestedAction: 'Review PM feedback and manually update story requirements or mark as done.',
      affectedEntity: {
        type: 'story',
        id: story.storyId,
        name: `${story.storyNumber}: ${story.storyTitle}`,
      },
      metadata: {
        projectId: story.projectId,
        projectName: story.projectName,
        validationFailures: story.validationFailures,
        pmFeedback: story.pmFeedback,
      },
      createdAt: new Date(),
    });
  }

  return warnings;
}

/**
 * Check for paused orchestration warnings
 */
async function checkPausedOrchestrationWarnings(orgId: string): Promise<SystemWarning[]> {
  const db = getDb();
  const warnings: SystemWarning[] = [];

  const pausedProjects = await db
    .select({
      projectId: projects.id,
      projectName: projects.name,
      pausedReason: projectOrchestration.pausedReason,
      updatedAt: projectOrchestration.updatedAt,
    })
    .from(projectOrchestration)
    .innerJoin(projects, eq(projectOrchestration.projectId, projects.id))
    .where(
      and(
        eq(projects.orgId, orgId),
        eq(projectOrchestration.status, 'paused')
      )
    );

  for (const project of pausedProjects) {
    warnings.push({
      id: `paused-orch-${project.projectId}`,
      type: 'orchestration_paused',
      severity: 'warning',
      title: `Project Paused: ${project.projectName}`,
      description: project.pausedReason ?? 'Orchestration is paused.',
      suggestedAction: 'Fix the underlying issue and resume the project.',
      affectedEntity: {
        type: 'project',
        id: project.projectId,
        name: project.projectName,
      },
      metadata: {
        pausedReason: project.pausedReason,
        pausedSince: project.updatedAt,
      },
      createdAt: new Date(),
    });
  }

  return warnings;
}

/**
 * Check for projects without agents assigned
 */
async function checkNoAgentsWarnings(orgId: string): Promise<SystemWarning[]> {
  const db = getDb();
  const warnings: SystemWarning[] = [];

  // Get active projects
  const activeProjects = await db
    .select({
      projectId: projects.id,
      projectName: projects.name,
    })
    .from(projects)
    .where(
      and(eq(projects.orgId, orgId), eq(projects.status, 'active'))
    );

  for (const project of activeProjects) {
    // Check if project has any agents
    const agents = await db
      .select({ id: projectAgents.id })
      .from(projectAgents)
      .where(eq(projectAgents.projectId, project.projectId))
      .limit(1);

    if (agents.length === 0) {
      warnings.push({
        id: `no-agents-${project.projectId}`,
        type: 'no_agents_assigned',
        severity: 'warning',
        title: `No Agents: ${project.projectName}`,
        description: 'Project has no agents assigned. Work cannot be processed.',
        suggestedAction: 'Assign agents to the project in project settings.',
        affectedEntity: {
          type: 'project',
          id: project.projectId,
          name: project.projectName,
        },
        metadata: {},
        createdAt: new Date(),
      });
    }
  }

  return warnings;
}

/**
 * Check for stalled projects (no activity in 24+ hours despite pending work)
 */
async function checkStalledProjectWarnings(orgId: string): Promise<SystemWarning[]> {
  const db = getDb();
  const warnings: SystemWarning[] = [];

  const staleThreshold = new Date(Date.now() - 24 * 60 * 60 * 1000);

  // Get active orchestrations with no recent activity
  const stalledProjects = await db
    .select({
      projectId: projects.id,
      projectName: projects.name,
      lastActivityAt: projectOrchestration.lastActivityAt,
      activeRunCount: projectOrchestration.activeRunCount,
    })
    .from(projectOrchestration)
    .innerJoin(projects, eq(projectOrchestration.projectId, projects.id))
    .where(
      and(
        eq(projects.orgId, orgId),
        eq(projectOrchestration.status, 'active'),
        sql`${projectOrchestration.lastActivityAt} < ${staleThreshold}`,
        eq(projectOrchestration.activeRunCount, 0)
      )
    );

  for (const project of stalledProjects) {
    // Check if there's actually pending work
    const pendingStories = await db
      .select({ id: stories.id })
      .from(stories)
      .innerJoin(prds, eq(stories.prdId, prds.id))
      .where(
        and(
          eq(prds.projectId, project.projectId),
          eq(stories.status, 'open')
        )
      )
      .limit(1);

    if (pendingStories.length > 0) {
      const hoursSinceActivity = Math.floor(
        (Date.now() - (project.lastActivityAt?.getTime() ?? 0)) / (60 * 60 * 1000)
      );

      warnings.push({
        id: `stalled-${project.projectId}`,
        type: 'project_stalled',
        severity: 'info',
        title: `Project Stalled: ${project.projectName}`,
        description: `No activity for ${hoursSinceActivity} hours despite pending work.`,
        suggestedAction: 'Check if there are dependency issues or blocked stories.',
        affectedEntity: {
          type: 'project',
          id: project.projectId,
          name: project.projectName,
        },
        metadata: {
          lastActivityAt: project.lastActivityAt,
          hoursSinceActivity,
        },
        createdAt: new Date(),
      });
    }
  }

  return warnings;
}

/**
 * Get suggested remediation actions for a warning
 */
export function getRemediationActions(warning: SystemWarning): RemediationAction {
  const actions: Record<WarningType, RemediationAction> = {
    credential_expired: {
      warningId: warning.id,
      warningType: 'credential_expired',
      action: 'refresh_credentials',
      canAutoRemediate: false,
      remediationSteps: [
        '1. Go to Settings → Claude Auth',
        '2. Click "Upload Fresh Credentials"',
        '3. Upload your ~/.claude/.credentials.json file',
        '4. Paused projects will auto-resume',
      ],
    },
    credential_expiring: {
      warningId: warning.id,
      warningType: 'credential_expiring',
      action: 'refresh_credentials',
      canAutoRemediate: false,
      remediationSteps: [
        '1. Go to Settings → Claude Auth',
        '2. Upload fresh credentials before expiration',
        '3. This prevents service interruption',
      ],
    },
    stuck_run: {
      warningId: warning.id,
      warningType: 'stuck_run',
      action: 'recover_run',
      canAutoRemediate: true,
      remediationSteps: [
        '1. System will automatically attempt recovery',
        '2. If stuck for >30 min, check pod logs in K8s',
        '3. May need to manually cancel and retry',
      ],
    },
    blocked_story: {
      warningId: warning.id,
      warningType: 'blocked_story',
      action: 'review_story',
      canAutoRemediate: false,
      remediationSteps: [
        '1. Review PM feedback on the story',
        '2. Update acceptance criteria if needed',
        '3. Unblock the story to retry',
        '4. Or mark as done if work is acceptable',
      ],
    },
    orchestration_paused: {
      warningId: warning.id,
      warningType: 'orchestration_paused',
      action: 'resume_orchestration',
      canAutoRemediate: true,
      remediationSteps: [
        '1. Fix the underlying issue (usually credentials)',
        '2. Project will auto-resume when issue is fixed',
        '3. Or manually resume in project settings',
      ],
    },
    no_agents_assigned: {
      warningId: warning.id,
      warningType: 'no_agents_assigned',
      action: 'assign_agents',
      canAutoRemediate: false,
      remediationSteps: [
        '1. Go to project settings',
        '2. Add agents to the project',
        '3. At minimum, add a backend_developer agent',
      ],
    },
    github_access_denied: {
      warningId: warning.id,
      warningType: 'github_access_denied',
      action: 'grant_github_access',
      canAutoRemediate: false,
      remediationSteps: [
        '1. Go to GitHub Settings → Applications',
        '2. Configure the Otto GitHub App',
        '3. Grant access to the required repository',
      ],
    },
    project_stalled: {
      warningId: warning.id,
      warningType: 'project_stalled',
      action: 'investigate_stall',
      canAutoRemediate: false,
      remediationSteps: [
        '1. Check for blocked or stuck stories',
        '2. Verify dependencies between stories',
        '3. Ensure agents are available',
        '4. Check credentials are valid',
      ],
    },
  };

  return actions[warning.type];
}

/**
 * Build a PM prompt context from system warnings
 * This is used by the orchestrator to inform the PM agent of issues
 */
export function buildWarningsPromptContext(warnings: SystemWarning[]): string {
  if (warnings.length === 0) {
    return 'System Status: All systems operational. No warnings.';
  }

  const lines: string[] = [
    `System Status: ${warnings.length} warning(s) detected`,
    '',
    'Current Issues:',
  ];

  for (const warning of warnings) {
    const remediation = getRemediationActions(warning);
    lines.push(
      `- [${warning.severity.toUpperCase()}] ${warning.title}`,
      `  Description: ${warning.description}`,
      `  Action: ${warning.suggestedAction}`,
      `  Auto-fix: ${remediation.canAutoRemediate ? 'Yes' : 'No (manual intervention required)'}`,
      ''
    );
  }

  return lines.join('\n');
}

/**
 * Log warnings check to health events
 */
export async function logWarningsCheck(
  orgId: string,
  summary: SystemWarningsSummary
): Promise<void> {
  if (summary.criticalCount > 0) {
    logger.warn('[SystemWarnings] Critical warnings detected', {
      orgId,
      criticalCount: summary.criticalCount,
      totalWarnings: summary.totalWarnings,
    });
  } else if (summary.warningCount > 0) {
    logger.info('[SystemWarnings] Warnings detected', {
      orgId,
      warningCount: summary.warningCount,
      totalWarnings: summary.totalWarnings,
    });
  }
}
