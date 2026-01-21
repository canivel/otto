/**
 * Organization context middleware
 * Sets organization context on requests by reading orgId from Clerk session or x-org-id header
 * Validates user membership and attaches org/membership to request object
 */

import { Request, Response, NextFunction } from 'express';
import { getAuth } from '@clerk/express';
import { getUserByClerkId } from '../services/userService.js';
import {
  getOrgByClerkId,
  getOrgById,
  getMembership,
} from '../services/organizationService.js';

/**
 * Organization context attached to request by orgContext middleware
 */
export interface OrgContextRequest extends Request {
  user: NonNullable<Request['user']>;
  org: NonNullable<Request['org']>;
  membership: NonNullable<Request['membership']>;
}

/**
 * Middleware that requires valid organization context
 *
 * Reads orgId from:
 * 1. Clerk session (auth.orgId) - takes precedence
 * 2. x-org-id header - fallback for API key auth or explicit override
 *
 * Validates that:
 * - User is authenticated and exists in local database
 * - Organization exists in local database
 * - User is a member of the organization
 *
 * Attaches to request:
 * - req.user: The local user record
 * - req.org: The organization record
 * - req.membership: The user's membership in the organization
 *
 * Returns 400 if no org context is provided
 * Returns 401 if user not found
 * Returns 403 if user is not a member of the organization
 * Returns 404 if organization not found
 */
export function requireOrgContext(
  req: Request,
  res: Response,
  next: NextFunction
): void {
  void handleOrgContext(req, res, next);
}

async function handleOrgContext(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const auth = getAuth(req);

    // Check if user is authenticated
    if (!auth.userId) {
      res.status(401).json({
        error: 'Unauthorized',
        message: 'Authentication required',
      });
      return;
    }

    // Get the user from local database
    const user = await getUserByClerkId(auth.userId);
    if (!user) {
      res.status(401).json({
        error: 'UserNotFound',
        message: 'User not found. Please sync your user account first.',
      });
      return;
    }

    // Get orgId from Clerk session or x-org-id header
    const clerkOrgId = auth.orgId;
    const headerOrgId = req.headers['x-org-id'];

    // Determine which org ID to use
    // Clerk session org takes precedence, then header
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

    // Look up the organization
    // If from Clerk session, look up by clerkOrgId
    // If from header, could be either clerkOrgId or local UUID
    let org = null;
    if (isClerkOrgId) {
      org = await getOrgByClerkId(orgId);
    } else {
      // Try both lookup methods for header - first as local UUID, then as Clerk ID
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

    // Check if user is a member of the organization
    const membership = await getMembership(user.id, org.id);
    if (!membership) {
      res.status(403).json({
        error: 'Forbidden',
        message: 'You are not a member of this organization',
      });
      return;
    }

    // Attach user, org, and membership to request
    req.user = user;
    req.org = org;
    req.membership = membership;

    next();
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to validate organization context';
    res.status(500).json({
      error: 'OrgContextError',
      message,
    });
  }
}
