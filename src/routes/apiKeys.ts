/**
 * API Keys routes
 * Handles API key CRUD endpoints
 */

import { Router, Request, Response } from 'express';
import {
  requireOrgContext,
  type OrgContextRequest,
} from '../middleware/orgContext.js';
import {
  listApiKeys,
  createApiKey,
  deleteApiKey,
  type CreateApiKeyData,
  type AuditContext,
} from '../services/apiKeyService.js';

const router = Router();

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
 * GET /api/api-keys
 * List user's API keys with pagination
 * Query params: limit (default 20), offset (default 0)
 */
async function listApiKeysHandler(req: Request, res: Response): Promise<void> {
  try {
    const orgReq = req as OrgContextRequest;

    // Parse pagination params
    const limit = Math.min(
      Math.max(parseInt(req.query['limit'] as string) || 20, 1),
      100
    );
    const offset = Math.max(parseInt(req.query['offset'] as string) || 0, 0);

    const result = await listApiKeys({
      userId: orgReq.user.id,
      orgId: orgReq.org.id,
      limit,
      offset,
    });

    res.status(200).json({
      apiKeys: result.apiKeys.map((k) => ({
        id: k.id,
        name: k.name,
        maskedKey: k.maskedKey,
        lastUsedAt: k.lastUsedAt,
        expiresAt: k.expiresAt,
        createdAt: k.createdAt,
      })),
      pagination: {
        total: result.total,
        limit: result.limit,
        offset: result.offset,
        hasMore: result.offset + result.apiKeys.length < result.total,
      },
    });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : 'Failed to list API keys';
    res.status(500).json({
      error: 'ListFailed',
      message,
    });
  }
}

/**
 * POST /api/api-keys
 * Create a new API key
 * Body: { name, expiresAt? }
 *
 * Returns the full API key ONCE - it cannot be retrieved later
 */
async function createApiKeyHandler(req: Request, res: Response): Promise<void> {
  try {
    const orgReq = req as OrgContextRequest;

    // Validate required fields
    const { name, expiresAt } = req.body as {
      name?: string;
      expiresAt?: string;
    };

    if (!name || typeof name !== 'string' || name.trim() === '') {
      res.status(400).json({
        error: 'ValidationError',
        message: 'API key name is required',
      });
      return;
    }

    if (name.trim().length > 255) {
      res.status(400).json({
        error: 'ValidationError',
        message: 'API key name must be 255 characters or less',
      });
      return;
    }

    // Parse expiresAt if provided
    let parsedExpiresAt: Date | null = null;
    if (expiresAt) {
      parsedExpiresAt = new Date(expiresAt);
      if (isNaN(parsedExpiresAt.getTime())) {
        res.status(400).json({
          error: 'ValidationError',
          message: 'Invalid expiresAt date format',
        });
        return;
      }
      if (parsedExpiresAt <= new Date()) {
        res.status(400).json({
          error: 'ValidationError',
          message: 'expiresAt must be a future date',
        });
        return;
      }
    }

    const keyData: CreateApiKeyData = {
      userId: orgReq.user.id,
      orgId: orgReq.org.id,
      name: name.trim(),
      expiresAt: parsedExpiresAt,
    };

    const context = buildAuditContext(orgReq);
    const result = await createApiKey(keyData, context);

    // Return full key only on creation
    res.status(201).json({
      apiKey: {
        id: result.apiKey.id,
        name: result.apiKey.name,
        // IMPORTANT: This is the only time the full key is shown
        key: result.key,
        expiresAt: result.apiKey.expiresAt,
        createdAt: result.apiKey.createdAt,
      },
      warning:
        'Store this API key securely. It will not be shown again.',
    });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : 'Failed to create API key';
    res.status(500).json({
      error: 'CreateFailed',
      message,
    });
  }
}

/**
 * DELETE /api/api-keys/:id
 * Revoke (delete) an API key
 */
async function deleteApiKeyHandler(req: Request, res: Response): Promise<void> {
  try {
    const orgReq = req as OrgContextRequest;
    const { id } = req.params;

    if (!id) {
      res.status(400).json({
        error: 'ValidationError',
        message: 'API key ID is required',
      });
      return;
    }

    const context = buildAuditContext(orgReq);
    const deleted = await deleteApiKey(id, orgReq.user.id, context);

    if (!deleted) {
      res.status(404).json({
        error: 'NotFound',
        message: 'API key not found',
      });
      return;
    }

    res.status(200).json({
      success: true,
      message: 'API key revoked successfully',
    });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : 'Failed to revoke API key';
    res.status(500).json({
      error: 'DeleteFailed',
      message,
    });
  }
}

// Wire up routes with requireOrgContext middleware
router.get('/', requireOrgContext, (req: Request, res: Response): void => {
  void listApiKeysHandler(req, res);
});

router.post('/', requireOrgContext, (req: Request, res: Response): void => {
  void createApiKeyHandler(req, res);
});

router.delete('/:id', requireOrgContext, (req: Request, res: Response): void => {
  void deleteApiKeyHandler(req, res);
});

export { router as apiKeysRouter };
