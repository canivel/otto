/**
 * Webhooks routes
 * Handles webhook CRUD API endpoints nested under projects
 */

import { Router, Request, Response } from 'express';
import {
  requireOrgContext,
  type OrgContextRequest,
} from '../middleware/orgContext.js';
import { getProjectByIdInOrg } from '../services/projectService.js';
import {
  listWebhooks,
  getWebhookByIdInProject,
  createWebhook,
  updateWebhook,
  deleteWebhook,
  getDeliveryHistory,
  deliverWebhook,
  WEBHOOK_EVENTS,
  type CreateWebhookData,
  type UpdateWebhookData,
  type AuditContext,
  type WebhookPayload,
} from '../services/webhookService.js';

// Router with mergeParams to access :projectId from parent route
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
 * Middleware to validate project exists and belongs to org
 */
async function validateProject(
  req: Request,
  res: Response
): Promise<boolean> {
  const orgReq = req as OrgContextRequest;
  const { projectId } = req.params;

  if (!projectId) {
    res.status(400).json({
      error: 'ValidationError',
      message: 'Project ID is required',
    });
    return false;
  }

  const project = await getProjectByIdInOrg(projectId, orgReq.org.id);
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
 * GET /api/projects/:projectId/webhooks
 * List webhooks for the project with pagination
 * Query params: limit (default 20), offset (default 0)
 */
async function listWebhooksHandler(req: Request, res: Response): Promise<void> {
  try {
    if (!(await validateProject(req, res))) return;

    const { projectId } = req.params;

    // Parse pagination params
    const limit = Math.min(
      Math.max(parseInt(req.query['limit'] as string) || 20, 1),
      100
    );
    const offset = Math.max(parseInt(req.query['offset'] as string) || 0, 0);

    const result = await listWebhooks({
      projectId: projectId!,
      limit,
      offset,
    });

    res.status(200).json({
      webhooks: result.webhooks.map((w) => ({
        id: w.id,
        projectId: w.projectId,
        url: w.url,
        events: w.events,
        active: w.active,
        createdAt: w.createdAt,
        // Note: secret is intentionally not returned for security
      })),
      pagination: {
        total: result.total,
        limit: result.limit,
        offset: result.offset,
        hasMore: result.offset + result.webhooks.length < result.total,
      },
    });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : 'Failed to list webhooks';
    res.status(500).json({
      error: 'ListFailed',
      message,
    });
  }
}

/**
 * POST /api/projects/:projectId/webhooks
 * Create a new webhook
 * Body: { url, events, active? }
 */
async function createWebhookHandler(
  req: Request,
  res: Response
): Promise<void> {
  try {
    if (!(await validateProject(req, res))) return;

    const orgReq = req as OrgContextRequest;
    const { projectId } = req.params;

    // Validate required fields
    const { url, events, active } = req.body as {
      url?: string;
      events?: string[];
      active?: boolean;
    };

    if (!url || typeof url !== 'string' || url.trim() === '') {
      res.status(400).json({
        error: 'ValidationError',
        message: 'Webhook URL is required',
      });
      return;
    }

    if (!events || !Array.isArray(events) || events.length === 0) {
      res.status(400).json({
        error: 'ValidationError',
        message: `Webhook events are required. Allowed events: ${WEBHOOK_EVENTS.join(', ')}`,
      });
      return;
    }

    const webhookData: CreateWebhookData = {
      projectId: projectId!,
      url: url.trim(),
      events,
    };

    if (typeof active === 'boolean') {
      webhookData.active = active;
    }

    const context = buildAuditContext(orgReq);
    const webhook = await createWebhook(webhookData, context);

    res.status(201).json({
      webhook: {
        id: webhook.id,
        projectId: webhook.projectId,
        url: webhook.url,
        // Return secret only on creation so user can store it
        secret: webhook.secret,
        events: webhook.events,
        active: webhook.active,
        createdAt: webhook.createdAt,
      },
    });
  } catch (error) {
    if (error instanceof Error) {
      const errorWithCode = error as Error & { code?: string };
      if (errorWithCode.code === 'INVALID_URL') {
        res.status(400).json({
          error: 'InvalidUrl',
          message: error.message,
        });
        return;
      }
      if (errorWithCode.code === 'INVALID_EVENTS') {
        res.status(400).json({
          error: 'InvalidEvents',
          message: error.message,
        });
        return;
      }
    }

    const message =
      error instanceof Error ? error.message : 'Failed to create webhook';
    res.status(500).json({
      error: 'CreateFailed',
      message,
    });
  }
}

/**
 * GET /api/projects/:projectId/webhooks/:id
 * Get webhook details by ID
 */
async function getWebhookHandler(req: Request, res: Response): Promise<void> {
  try {
    if (!(await validateProject(req, res))) return;

    const { projectId, id } = req.params;

    if (!id) {
      res.status(400).json({
        error: 'ValidationError',
        message: 'Webhook ID is required',
      });
      return;
    }

    const webhook = await getWebhookByIdInProject(id, projectId!);

    if (!webhook) {
      res.status(404).json({
        error: 'NotFound',
        message: 'Webhook not found',
      });
      return;
    }

    res.status(200).json({
      webhook: {
        id: webhook.id,
        projectId: webhook.projectId,
        url: webhook.url,
        events: webhook.events,
        active: webhook.active,
        createdAt: webhook.createdAt,
        // Note: secret is intentionally not returned for security
      },
    });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : 'Failed to get webhook';
    res.status(500).json({
      error: 'GetFailed',
      message,
    });
  }
}

/**
 * PATCH /api/projects/:projectId/webhooks/:id
 * Update webhook
 * Body: { url?, events?, active? }
 */
async function updateWebhookHandler(
  req: Request,
  res: Response
): Promise<void> {
  try {
    if (!(await validateProject(req, res))) return;

    const orgReq = req as OrgContextRequest;
    const { projectId, id } = req.params;

    if (!id) {
      res.status(400).json({
        error: 'ValidationError',
        message: 'Webhook ID is required',
      });
      return;
    }

    const { url, events, active } = req.body as {
      url?: string;
      events?: string[];
      active?: boolean;
    };

    const updateData: UpdateWebhookData = {};
    if (url !== undefined) updateData.url = url.trim();
    if (events !== undefined) updateData.events = events;
    if (active !== undefined) updateData.active = active;

    const context = buildAuditContext(orgReq);
    const webhook = await updateWebhook(id, projectId!, updateData, context);

    res.status(200).json({
      webhook: {
        id: webhook.id,
        projectId: webhook.projectId,
        url: webhook.url,
        events: webhook.events,
        active: webhook.active,
        createdAt: webhook.createdAt,
      },
    });
  } catch (error) {
    if (error instanceof Error) {
      const errorWithCode = error as Error & { code?: string };
      if (errorWithCode.code === 'NOT_FOUND') {
        res.status(404).json({
          error: 'NotFound',
          message: 'Webhook not found',
        });
        return;
      }
      if (errorWithCode.code === 'INVALID_URL') {
        res.status(400).json({
          error: 'InvalidUrl',
          message: error.message,
        });
        return;
      }
      if (errorWithCode.code === 'INVALID_EVENTS') {
        res.status(400).json({
          error: 'InvalidEvents',
          message: error.message,
        });
        return;
      }
    }

    const message =
      error instanceof Error ? error.message : 'Failed to update webhook';
    res.status(500).json({
      error: 'UpdateFailed',
      message,
    });
  }
}

/**
 * DELETE /api/projects/:projectId/webhooks/:id
 * Delete webhook
 */
async function deleteWebhookHandler(
  req: Request,
  res: Response
): Promise<void> {
  try {
    if (!(await validateProject(req, res))) return;

    const orgReq = req as OrgContextRequest;
    const { projectId, id } = req.params;

    if (!id) {
      res.status(400).json({
        error: 'ValidationError',
        message: 'Webhook ID is required',
      });
      return;
    }

    const context = buildAuditContext(orgReq);
    const deleted = await deleteWebhook(id, projectId!, context);

    if (!deleted) {
      res.status(404).json({
        error: 'NotFound',
        message: 'Webhook not found',
      });
      return;
    }

    res.status(200).json({
      success: true,
      message: 'Webhook deleted successfully',
    });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : 'Failed to delete webhook';
    res.status(500).json({
      error: 'DeleteFailed',
      message,
    });
  }
}

/**
 * GET /api/projects/:projectId/webhooks/:id/deliveries
 * Get webhook delivery history
 * Query params: limit (default 50), offset (default 0)
 */
async function getDeliveriesHandler(
  req: Request,
  res: Response
): Promise<void> {
  try {
    if (!(await validateProject(req, res))) return;

    const { projectId, id } = req.params;

    if (!id) {
      res.status(400).json({
        error: 'ValidationError',
        message: 'Webhook ID is required',
      });
      return;
    }

    // Verify webhook belongs to project
    const webhook = await getWebhookByIdInProject(id, projectId!);
    if (!webhook) {
      res.status(404).json({
        error: 'NotFound',
        message: 'Webhook not found',
      });
      return;
    }

    // Parse pagination params
    const limit = Math.min(
      Math.max(parseInt(req.query['limit'] as string) || 50, 1),
      100
    );
    const offset = Math.max(parseInt(req.query['offset'] as string) || 0, 0);

    const deliveries = await getDeliveryHistory(id, limit, offset);

    res.status(200).json({
      deliveries: deliveries.map((d) => ({
        id: d.id,
        webhookId: d.webhookId,
        event: d.event,
        payload: d.payload,
        responseStatus: d.responseStatus,
        responseBody: d.responseBody,
        deliveredAt: d.deliveredAt,
      })),
      pagination: {
        limit,
        offset,
      },
    });
  } catch (error) {
    const message =
      error instanceof Error
        ? error.message
        : 'Failed to get webhook deliveries';
    res.status(500).json({
      error: 'GetDeliveriesFailed',
      message,
    });
  }
}

// Wire up routes with requireOrgContext middleware
router.get('/', requireOrgContext, (req: Request, res: Response): void => {
  void listWebhooksHandler(req, res);
});

router.post('/', requireOrgContext, (req: Request, res: Response): void => {
  void createWebhookHandler(req, res);
});

router.get('/:id', requireOrgContext, (req: Request, res: Response): void => {
  void getWebhookHandler(req, res);
});

router.patch('/:id', requireOrgContext, (req: Request, res: Response): void => {
  void updateWebhookHandler(req, res);
});

router.delete(
  '/:id',
  requireOrgContext,
  (req: Request, res: Response): void => {
    void deleteWebhookHandler(req, res);
  }
);

router.get(
  '/:id/deliveries',
  requireOrgContext,
  (req: Request, res: Response): void => {
    void getDeliveriesHandler(req, res);
  }
);

/**
 * POST /api/projects/:projectId/webhooks/:id/test
 * Send a test payload to the webhook
 */
async function testWebhookHandler(req: Request, res: Response): Promise<void> {
  try {
    if (!(await validateProject(req, res))) return;

    const { projectId, id } = req.params;

    if (!id) {
      res.status(400).json({
        error: 'ValidationError',
        message: 'Webhook ID is required',
      });
      return;
    }

    // Verify webhook belongs to project
    const webhook = await getWebhookByIdInProject(id, projectId!);
    if (!webhook) {
      res.status(404).json({
        error: 'NotFound',
        message: 'Webhook not found',
      });
      return;
    }

    // Create test payload
    const testPayload: WebhookPayload = {
      event: 'run.completed' as const,
      timestamp: new Date().toISOString(),
      data: {
        test: true,
        message: 'This is a test webhook delivery from Otto Cloud',
        webhookId: webhook.id,
        projectId: webhook.projectId,
      },
    };

    // Deliver the test webhook
    const result = await deliverWebhook(webhook, testPayload);

    res.status(200).json({
      success: result.success,
      deliveryId: result.deliveryId,
      responseStatus: result.responseStatus,
      responseBody: result.responseBody,
      error: result.error,
    });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : 'Failed to test webhook';
    res.status(500).json({
      error: 'TestFailed',
      message,
    });
  }
}

router.post(
  '/:id/test',
  requireOrgContext,
  (req: Request, res: Response): void => {
    void testWebhookHandler(req, res);
  }
);

export { router as webhooksRouter };
