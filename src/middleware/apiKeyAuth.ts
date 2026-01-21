/**
 * API Key authentication middleware
 * Supports both Clerk session authentication and API key authentication
 */

import { Request, Response, NextFunction } from 'express';
import { getAuth } from '@clerk/express';
import { getUserByClerkId, getUserById } from '../services/userService.js';
import { validateApiKey } from '../services/apiKeyService.js';
import { getOrgById, getMembership } from '../services/organizationService.js';

/**
 * Extended request with API key authentication context
 */
export interface ApiKeyAuthRequest extends Request {
  user: NonNullable<Request['user']>;
  org: NonNullable<Request['org']>;
  membership: NonNullable<Request['membership']>;
  authMethod: 'clerk' | 'api_key';
}

/**
 * Middleware that supports both Clerk session and API key authentication
 *
 * Authentication methods (in order of precedence):
 * 1. Clerk session token (via Authorization: Bearer <clerk_token>)
 * 2. API key (via Authorization: Bearer otto_<key> or X-API-Key header)
 *
 * For Clerk sessions, the organization context comes from:
 * - Clerk session org (auth.orgId)
 * - x-org-id header
 *
 * For API keys, the organization context is embedded in the key itself
 *
 * Returns:
 * - 401 if no valid authentication provided
 * - 401 if API key is revoked or expired
 * - 403 if user is not a member of the organization
 */
export function requireApiKeyOrSession(
  req: Request,
  res: Response,
  next: NextFunction
): void {
  void handleApiKeyOrSession(req, res, next);
}

async function handleApiKeyOrSession(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    // Check for API key in headers
    const apiKey = extractApiKey(req);

    if (apiKey) {
      // Authenticate via API key
      await authenticateWithApiKey(req, res, next, apiKey);
      return;
    }

    // Fall back to Clerk session authentication
    await authenticateWithClerk(req, res, next);
  } catch (error) {
    const message =
      error instanceof Error ? error.message : 'Authentication failed';
    res.status(500).json({
      error: 'AuthError',
      message,
    });
  }
}

/**
 * Extract API key from request headers
 * Supports:
 * - Authorization: Bearer otto_<key>
 * - X-API-Key: otto_<key>
 */
function extractApiKey(req: Request): string | null {
  // Check X-API-Key header first
  const xApiKey = req.headers['x-api-key'];
  if (typeof xApiKey === 'string' && xApiKey.startsWith('otto_')) {
    return xApiKey;
  }

  // Check Authorization header for Bearer token starting with otto_
  const authHeader = req.headers['authorization'];
  if (typeof authHeader === 'string' && authHeader.startsWith('Bearer otto_')) {
    return authHeader.slice(7); // Remove "Bearer " prefix
  }

  return null;
}

/**
 * Authenticate request using API key
 */
async function authenticateWithApiKey(
  req: Request,
  res: Response,
  next: NextFunction,
  apiKey: string
): Promise<void> {
  const result = await validateApiKey(apiKey);

  if (!result.valid || !result.apiKey) {
    res.status(401).json({
      error: 'Unauthorized',
      message: result.error ?? 'Invalid API key',
    });
    return;
  }

  // Get user from database
  const user = await getUserById(result.userId!);
  if (!user) {
    res.status(401).json({
      error: 'Unauthorized',
      message: 'User not found',
    });
    return;
  }

  // Get organization from API key's embedded org
  const org = await getOrgById(result.orgId!);
  if (!org) {
    res.status(401).json({
      error: 'Unauthorized',
      message: 'Organization not found',
    });
    return;
  }

  // Verify user is still a member of the org
  const membership = await getMembership(user.id, org.id);
  if (!membership) {
    res.status(403).json({
      error: 'Forbidden',
      message: 'You are not a member of this organization',
    });
    return;
  }

  // Attach context to request
  req.user = user;
  req.org = org;
  req.membership = membership;
  (req as ApiKeyAuthRequest).authMethod = 'api_key';

  next();
}

/**
 * Authenticate request using Clerk session
 */
async function authenticateWithClerk(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  const auth = getAuth(req);

  if (!auth.userId) {
    res.status(401).json({
      error: 'Unauthorized',
      message: 'Missing or invalid session. Provide a valid Clerk session or API key.',
    });
    return;
  }

  // Get user from database
  const user = await getUserByClerkId(auth.userId);
  if (!user) {
    res.status(401).json({
      error: 'UserNotFound',
      message: 'User not found. Please sync your user account first.',
    });
    return;
  }

  // Get org context from Clerk session or header
  const clerkOrgId = auth.orgId;
  const headerOrgId = req.headers['x-org-id'];

  let orgId: string | null = null;
  let isClerkOrgId = false;

  if (clerkOrgId) {
    orgId = clerkOrgId;
    isClerkOrgId = true;
  } else if (typeof headerOrgId === 'string' && headerOrgId.trim()) {
    orgId = headerOrgId.trim();
    isClerkOrgId = false;
  }

  if (!orgId) {
    res.status(400).json({
      error: 'MissingOrgContext',
      message: 'Organization context required. Set via Clerk session or x-org-id header.',
    });
    return;
  }

  // Look up organization
  const { getOrgByClerkId } = await import('../services/organizationService.js');
  let org = null;

  if (isClerkOrgId) {
    org = await getOrgByClerkId(orgId);
  } else {
    org = await getOrgById(orgId);
    if (!org) {
      org = await getOrgByClerkId(orgId);
    }
  }

  if (!org) {
    res.status(404).json({
      error: 'OrgNotFound',
      message: 'Organization not found. Please sync the organization first.',
    });
    return;
  }

  // Verify membership
  const membership = await getMembership(user.id, org.id);
  if (!membership) {
    res.status(403).json({
      error: 'Forbidden',
      message: 'You are not a member of this organization',
    });
    return;
  }

  // Attach context to request
  req.user = user;
  req.org = org;
  req.membership = membership;
  (req as ApiKeyAuthRequest).authMethod = 'clerk';

  next();
}
