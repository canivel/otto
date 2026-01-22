/**
 * Device authentication routes
 * Implements OAuth 2.0 Device Authorization Grant (RFC 8628) endpoints
 */

import { Router, Request, Response } from 'express';
import {
  createDeviceCode,
  pollForToken,
} from '../services/deviceCodeService.js';
import { requireAuth } from '../middleware/requireAuth.js';
import { getAuth } from '@clerk/express';
import { getUserByClerkId } from '../services/userService.js';
import { getOrgByClerkId, getMembership } from '../services/organizationService.js';
import { createApiKey } from '../services/apiKeyService.js';
import { getDb } from '../db/index.js';
import { deviceCodes } from '../db/schema/index.js';
import { eq } from 'drizzle-orm';

const router = Router();

/**
 * POST /api/auth/device/code
 * Request a new device code for CLI authentication
 *
 * Response:
 * {
 *   device_code: string,     // Code for polling
 *   user_code: string,       // Code displayed to user
 *   verification_uri: string,// Base URL for verification
 *   verification_uri_complete: string, // Full URL with code
 *   expires_in: number,      // Seconds until expiration
 *   interval: number         // Polling interval in seconds
 * }
 */
router.post('/code', (_req: Request, res: Response): void => {
  void handleCreateDeviceCode(_req, res);
});

async function handleCreateDeviceCode(_req: Request, res: Response): Promise<void> {
  try {
    const result = await createDeviceCode();

    res.status(200).json({
      device_code: result.deviceCode,
      user_code: result.userCode,
      verification_uri: result.verificationUri,
      verification_uri_complete: result.verificationUriComplete,
      expires_in: result.expiresIn,
      interval: result.interval,
    });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : 'Failed to create device code';
    res.status(500).json({
      error: 'server_error',
      error_description: message,
    });
  }
}

/**
 * POST /api/auth/device/token
 * Poll for token using device code
 *
 * Body:
 * {
 *   device_code: string,
 *   grant_type: "urn:ietf:params:oauth:grant-type:device_code"
 * }
 *
 * Response (success):
 * {
 *   access_token: string,  // API key for CLI
 *   token_type: "Bearer",
 *   org_id: string
 * }
 *
 * Response (pending):
 * {
 *   error: "authorization_pending",
 *   error_description: string
 * }
 *
 * Response (expired):
 * {
 *   error: "expired_token",
 *   error_description: string
 * }
 */
router.post('/token', (req: Request, res: Response): void => {
  void handlePollToken(req, res);
});

async function handlePollToken(req: Request, res: Response): Promise<void> {
  try {
    const { device_code, grant_type } = req.body as {
      device_code?: string;
      grant_type?: string;
    };

    // Validate grant type
    if (grant_type !== 'urn:ietf:params:oauth:grant-type:device_code') {
      res.status(400).json({
        error: 'unsupported_grant_type',
        error_description: 'Invalid grant_type. Use "urn:ietf:params:oauth:grant-type:device_code".',
      });
      return;
    }

    // Validate device code
    if (!device_code || typeof device_code !== 'string') {
      res.status(400).json({
        error: 'invalid_request',
        error_description: 'Missing device_code parameter.',
      });
      return;
    }

    const result = await pollForToken(device_code);

    if (result.status === 'authorized') {
      res.status(200).json({
        access_token: result.apiKey,
        token_type: 'Bearer',
        org_id: result.orgId,
      });
    } else if (result.status === 'pending') {
      // RFC 8628 specifies HTTP 400 for pending status
      res.status(400).json({
        error: result.error,
        error_description: result.errorDescription,
      });
    } else if (result.status === 'expired') {
      res.status(400).json({
        error: result.error,
        error_description: result.errorDescription,
      });
    } else {
      res.status(400).json({
        error: result.error ?? 'invalid_grant',
        error_description: result.errorDescription ?? 'Invalid device code.',
      });
    }
  } catch (error) {
    const message =
      error instanceof Error ? error.message : 'Failed to poll for token';
    res.status(500).json({
      error: 'server_error',
      error_description: message,
    });
  }
}

/**
 * POST /api/auth/device/verify
 * Verify a device code (called from browser after user logs in)
 *
 * Requires authentication via Clerk session
 *
 * Body:
 * {
 *   user_code: string
 * }
 *
 * Response:
 * {
 *   success: boolean,
 *   message: string
 * }
 */
router.post('/verify', requireAuth, (req: Request, res: Response): void => {
  void handleVerifyDeviceCode(req, res);
});

async function handleVerifyDeviceCode(req: Request, res: Response): Promise<void> {
  try {
    const { user_code } = req.body as { user_code?: string };

    if (!user_code || typeof user_code !== 'string') {
      res.status(400).json({
        success: false,
        message: 'Missing user_code parameter.',
      });
      return;
    }

    // Get the authenticated user from Clerk
    const auth = getAuth(req);
    if (!auth.userId) {
      res.status(401).json({
        success: false,
        message: 'Not authenticated.',
      });
      return;
    }

    // Get local user
    const user = await getUserByClerkId(auth.userId);
    if (!user) {
      res.status(401).json({
        success: false,
        message: 'User not found. Please sync your account first.',
      });
      return;
    }

    // Get org context from Clerk session or header
    const clerkOrgId = auth.orgId;
    const headerOrgId = req.headers['x-org-id'];
    const orgIdStr = clerkOrgId ?? (typeof headerOrgId === 'string' ? headerOrgId : null);

    if (!orgIdStr) {
      res.status(400).json({
        success: false,
        message: 'No organization selected. Please select an organization first.',
      });
      return;
    }

    // Get local org
    const org = await getOrgByClerkId(orgIdStr);
    if (!org) {
      res.status(404).json({
        success: false,
        message: 'Organization not found. Please sync the organization first.',
      });
      return;
    }

    // Verify membership
    const membership = await getMembership(user.id, org.id);
    if (!membership) {
      res.status(403).json({
        success: false,
        message: 'You are not a member of this organization.',
      });
      return;
    }

    // Create an API key for the CLI
    const auditContext = req.ip
      ? { userId: user.id, orgId: org.id, ipAddress: req.ip }
      : { userId: user.id, orgId: org.id };

    const { key: apiKey } = await createApiKey(
      {
        userId: user.id,
        orgId: org.id,
        name: 'CLI Device Auth',
        expiresAt: null, // No expiration for CLI keys
      },
      auditContext
    );

    // Update the device code with the API key
    const db = getDb();
    const normalizedCode = user_code.toUpperCase();

    const updateResult = await db
      .update(deviceCodes)
      .set({
        verified: true,
        userId: user.id,
        orgId: org.id,
        apiKey: apiKey,
      })
      .where(eq(deviceCodes.userCode, normalizedCode))
      .returning();

    if (updateResult.length === 0) {
      // Try without dashes
      const codeWithoutDashes = normalizedCode.replace(/-/g, '');
      const withDashes = `${codeWithoutDashes.slice(0, 4)}-${codeWithoutDashes.slice(4)}`;

      const retryResult = await db
        .update(deviceCodes)
        .set({
          verified: true,
          userId: user.id,
          orgId: org.id,
          apiKey: apiKey,
        })
        .where(eq(deviceCodes.userCode, withDashes))
        .returning();

      if (retryResult.length === 0) {
        res.status(404).json({
          success: false,
          message: 'Device code not found or expired.',
        });
        return;
      }
    }

    res.status(200).json({
      success: true,
      message: 'Device authorized successfully. You can close this window.',
    });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : 'Failed to verify device code';
    res.status(500).json({
      success: false,
      message,
    });
  }
}

export { router as deviceRouter };
