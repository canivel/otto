/**
 * GitHub Issue Sync routes
 * Handles GitHub issue synchronization configuration and webhooks
 */

import { Router, Request, Response } from 'express';
import crypto from 'crypto';
import { requireOrgContext, type OrgContextRequest } from '../middleware/orgContext.js';
import { getProjectByIdInOrg } from '../services/projectService.js';
import {
  getSyncConfig,
  upsertSyncConfig,
  syncIssuesFromGitHub,
  handleIssueWebhook,
  type SyncResult,
} from '../services/githubIssueSyncService.js';
import { type AuditContext } from '../services/featureRequestService.js';
import logger from '../utils/logger.js';

const router = Router({ mergeParams: true });

/**
 * Get client IP address from request
 */
function getClientIp(req: Request): string | undefined {
  const forwarded = req.headers['x-forwarded-for'];
  if (typeof forwarded === 'string') {
    return forwarded.split(',')[0]?.trim();
  }
  return req.socket.remoteAddress;
}

/**
 * Build audit context from org context request
 */
function buildAuditContext(req: OrgContextRequest): AuditContext {
  const context: AuditContext = {
    userId: req.user.id,
    orgId: req.org.id,
  };
  const ipAddress = getClientIp(req);
  if (ipAddress) {
    context.ipAddress = ipAddress;
  }
  return context;
}

/**
 * Verify project exists and belongs to the org
 */
async function verifyProject(
  projectId: string,
  orgId: string,
  res: Response
): Promise<boolean> {
  const project = await getProjectByIdInOrg(projectId, orgId);
  if (!project) {
    res.status(404).json({
      error: 'NotFound',
      message: 'Project not found',
    });
    return false;
  }
  return true;
}

/**
 * GET /api/projects/:projectId/github-issues/config
 * Get GitHub issue sync configuration for a project
 */
async function getConfigHandler(req: Request, res: Response): Promise<void> {
  try {
    const orgReq = req as OrgContextRequest;
    const { projectId } = req.params;

    if (!projectId) {
      res.status(400).json({
        error: 'ValidationError',
        message: 'Project ID is required',
      });
      return;
    }

    const projectExists = await verifyProject(projectId, orgReq.org.id, res);
    if (!projectExists) return;

    const config = await getSyncConfig(projectId);

    if (!config) {
      res.status(200).json({
        config: {
          projectId,
          enabled: false,
          syncDirection: 'bidirectional',
          labelFilter: null,
          autoCreateFromLabels: null,
          completionLabel: 'done',
          lastSyncAt: null,
        },
      });
      return;
    }

    res.status(200).json({
      config: {
        id: config.id,
        projectId: config.projectId,
        enabled: config.enabled,
        syncDirection: config.syncDirection,
        labelFilter: config.labelFilter,
        autoCreateFromLabels: config.autoCreateFromLabels,
        completionLabel: config.completionLabel,
        lastSyncAt: config.lastSyncAt,
        createdAt: config.createdAt,
        updatedAt: config.updatedAt,
      },
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to get sync config';
    res.status(500).json({
      error: 'GetFailed',
      message,
    });
  }
}

/**
 * PUT /api/projects/:projectId/github-issues/config
 * Update GitHub issue sync configuration
 */
async function updateConfigHandler(req: Request, res: Response): Promise<void> {
  try {
    const orgReq = req as OrgContextRequest;
    const { projectId } = req.params;

    if (!projectId) {
      res.status(400).json({
        error: 'ValidationError',
        message: 'Project ID is required',
      });
      return;
    }

    const projectExists = await verifyProject(projectId, orgReq.org.id, res);
    if (!projectExists) return;

    const body = req.body as Record<string, unknown>;

    // Validate sync direction
    const validDirections = ['import_only', 'export_only', 'bidirectional'];
    if (body['syncDirection'] && !validDirections.includes(body['syncDirection'] as string)) {
      res.status(400).json({
        error: 'ValidationError',
        message: `Invalid syncDirection. Must be one of: ${validDirections.join(', ')}`,
      });
      return;
    }

    const config = await upsertSyncConfig(projectId, {
      enabled: typeof body['enabled'] === 'boolean' ? body['enabled'] : undefined,
      syncDirection: body['syncDirection'] as 'import_only' | 'export_only' | 'bidirectional' | undefined,
      labelFilter: Array.isArray(body['labelFilter']) ? body['labelFilter'] : undefined,
      autoCreateFromLabels: Array.isArray(body['autoCreateFromLabels']) ? body['autoCreateFromLabels'] : undefined,
      completionLabel: typeof body['completionLabel'] === 'string' ? body['completionLabel'] : undefined,
    });

    res.status(200).json({
      config: {
        id: config.id,
        projectId: config.projectId,
        enabled: config.enabled,
        syncDirection: config.syncDirection,
        labelFilter: config.labelFilter,
        autoCreateFromLabels: config.autoCreateFromLabels,
        completionLabel: config.completionLabel,
        lastSyncAt: config.lastSyncAt,
        createdAt: config.createdAt,
        updatedAt: config.updatedAt,
      },
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to update sync config';
    res.status(500).json({
      error: 'UpdateFailed',
      message,
    });
  }
}

/**
 * POST /api/projects/:projectId/github-issues/sync
 * Trigger a manual sync of GitHub issues
 */
async function syncHandler(req: Request, res: Response): Promise<void> {
  try {
    const orgReq = req as OrgContextRequest;
    const { projectId } = req.params;

    if (!projectId) {
      res.status(400).json({
        error: 'ValidationError',
        message: 'Project ID is required',
      });
      return;
    }

    const projectExists = await verifyProject(projectId, orgReq.org.id, res);
    if (!projectExists) return;

    const context = buildAuditContext(orgReq);
    const result: SyncResult = await syncIssuesFromGitHub(projectId, orgReq.org.id, context);

    res.status(200).json({
      result: {
        imported: result.imported,
        updated: result.updated,
        closed: result.closed,
        errors: result.errors,
      },
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to sync GitHub issues';
    res.status(500).json({
      error: 'SyncFailed',
      message,
    });
  }
}

// Webhook router (separate, not under project context)
const webhookRouter = Router();

/**
 * Verify GitHub webhook signature
 */
function verifyWebhookSignature(
  payload: string,
  signature: string | undefined,
  secret: string
): boolean {
  if (!signature) return false;

  const hmac = crypto.createHmac('sha256', secret);
  hmac.update(payload);
  const expectedSignature = `sha256=${hmac.digest('hex')}`;

  return crypto.timingSafeEqual(
    Buffer.from(signature),
    Buffer.from(expectedSignature)
  );
}

/**
 * POST /api/github/webhooks/issues
 * Handle GitHub issue webhook events
 */
async function webhookHandler(req: Request, res: Response): Promise<void> {
  try {
    const signature = req.headers['x-hub-signature-256'] as string | undefined;
    const event = req.headers['x-github-event'] as string | undefined;

    // Verify this is an issues event
    if (event !== 'issues') {
      res.status(200).json({ message: 'Event ignored (not issues)' });
      return;
    }

    // Get webhook secret from environment
    const webhookSecret = process.env['GITHUB_WEBHOOK_SECRET'];
    if (webhookSecret) {
      const payload = JSON.stringify(req.body);
      if (!verifyWebhookSignature(payload, signature, webhookSecret)) {
        res.status(401).json({
          error: 'Unauthorized',
          message: 'Invalid webhook signature',
        });
        return;
      }
    }

    const body = req.body as {
      action: string;
      issue: {
        id: number;
        number: number;
        title: string;
        body: string | null;
        state: 'open' | 'closed';
        labels: Array<{ name: string }>;
        milestone: { title: string } | null;
        user: { login: string } | null;
        html_url: string;
        created_at: string;
        updated_at: string;
      };
      repository: { full_name: string };
    };

    // Use a system context for webhook-triggered actions
    const context: AuditContext = {
      userId: 'system',
      orgId: 'system',
    };

    const result = await handleIssueWebhook(
      {
        action: body.action,
        issue: body.issue,
        repository: body.repository,
      },
      context
    );

    logger.info('GitHub webhook processed', {
      action: body.action,
      issueNumber: body.issue.number,
      handled: result.handled,
    });

    res.status(200).json(result);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to process webhook';
    logger.error('GitHub webhook error', { error: message });
    res.status(500).json({
      error: 'WebhookFailed',
      message,
    });
  }
}

// Wire up project-scoped routes
router.get('/config', requireOrgContext, (req: Request, res: Response): void => {
  void getConfigHandler(req, res);
});

router.put('/config', requireOrgContext, (req: Request, res: Response): void => {
  void updateConfigHandler(req, res);
});

router.post('/sync', requireOrgContext, (req: Request, res: Response): void => {
  void syncHandler(req, res);
});

// Wire up webhook route (no auth - uses signature verification)
webhookRouter.post('/issues', (req: Request, res: Response): void => {
  void webhookHandler(req, res);
});

export { router as githubIssueSyncRouter, webhookRouter as githubWebhookRouter };
