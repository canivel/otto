/**
 * Organization routes
 * Handles org-related API endpoints including sync and listing
 */

import { Router, Request, Response } from 'express';
import { clerkClient, getAuth } from '@clerk/express';
import { requireAuth, type AuthenticatedRequest } from '../middleware/requireAuth.js';
import { getUserByClerkId } from '../services/userService.js';
import { logger } from '../utils/logger.js';
import {
  syncOrgFromClerk,
  syncMembershipFromClerk,
  getOrgsForUser,
  getOrgById,
  getMembership,
  type ClerkOrgData,
  type ClerkMembershipData,
} from '../services/organizationService.js';

const router = Router();

/**
 * POST /api/orgs/sync
 * Sync the active organization from Clerk session to the local database
 * Creates/updates the org and the user's membership
 */
async function syncOrgHandler(req: Request, res: Response): Promise<void> {
  // Early debug log
  logger.info('syncOrgHandler entered');

  try {
    const authReq = req as AuthenticatedRequest;
    const auth = getAuth(req);

    // Debug: check if auth is set
    logger.info('syncOrgHandler auth check:', {
      hasAuthReqAuth: !!authReq.authContext,
      authUserId: auth.userId,
      authOrgId: auth.orgId,
    });

    const { userId: clerkUserId } = authReq.authContext;

    // Get the active organization from the Clerk session or x-org-id header
    // x-org-id header is used when org ID isn't in the JWT (Clerk default behavior)
    const clerkSessionOrgId = auth.orgId;
    const headerOrgId = req.headers['x-org-id'];
    const orgId = clerkSessionOrgId || (typeof headerOrgId === 'string' ? headerOrgId : null);

    // Debug logging
    logger.info('syncOrgHandler orgId:', {
      clerkSessionOrgId,
      headerOrgId,
      orgId,
    });

    if (!orgId) {
      res.status(400).json({
        error: 'NoOrganization',
        message: 'No organization selected in the current session',
      });
      return;
    }

    // Fetch the organization details from Clerk
    const clerkOrg = await clerkClient.organizations.getOrganization({
      organizationId: orgId,
    });

    // Prepare org data for sync
    const clerkOrgData: ClerkOrgData = {
      clerkOrgId: clerkOrg.id,
      name: clerkOrg.name,
      slug: clerkOrg.slug ?? clerkOrg.id,
    };

    // Sync the organization
    const { organization, created: orgCreated } = await syncOrgFromClerk(clerkOrgData);

    // Get the user's role from Clerk
    const orgRole = auth.orgRole ?? 'org:member';
    // Map Clerk org roles to our role enum
    const role: 'owner' | 'admin' | 'member' =
      orgRole === 'org:admin' ? 'admin' :
      orgRole === 'org:owner' ? 'owner' :
      'member';

    // Prepare membership data
    const clerkMembershipData: ClerkMembershipData = {
      clerkOrgId: clerkOrg.id,
      clerkUserId,
      role,
    };

    // Sync the membership
    const { membership, created: membershipCreated } = await syncMembershipFromClerk(clerkMembershipData);

    res.status(orgCreated || membershipCreated ? 201 : 200).json({
      organization: {
        id: organization.id,
        name: organization.name,
        slug: organization.slug,
        plan: organization.plan,
        createdAt: organization.createdAt,
        updatedAt: organization.updatedAt,
      },
      membership: {
        id: membership.id,
        role: membership.role,
        createdAt: membership.createdAt,
      },
      created: {
        organization: orgCreated,
        membership: membershipCreated,
      },
    });
  } catch (error) {
    logger.error('syncOrgHandler error:', { error, message: error instanceof Error ? error.message : 'unknown' });
    const message = error instanceof Error ? error.message : 'Failed to sync organization';
    res.status(500).json({
      error: 'SyncFailed',
      message,
    });
  }
}

/**
 * GET /api/orgs
 * List all organizations the user is a member of
 */
async function listOrgsHandler(req: Request, res: Response): Promise<void> {
  try {
    const authReq = req as AuthenticatedRequest;
    const { userId: clerkUserId } = authReq.authContext;

    // Find the local user
    const user = await getUserByClerkId(clerkUserId);
    if (!user) {
      res.status(404).json({
        error: 'UserNotFound',
        message: 'User not found. Please sync your user account first.',
      });
      return;
    }

    // Get all organizations for the user
    const orgs = await getOrgsForUser(user.id);

    res.status(200).json({
      organizations: orgs.map((org) => ({
        id: org.id,
        name: org.name,
        slug: org.slug,
        plan: org.plan,
        createdAt: org.createdAt,
        updatedAt: org.updatedAt,
      })),
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to list organizations';
    res.status(500).json({
      error: 'ListFailed',
      message,
    });
  }
}

/**
 * GET /api/orgs/:orgId
 * Get a single organization by ID
 * Returns 403 if the user is not a member
 */
async function getOrgHandler(req: Request, res: Response): Promise<void> {
  try {
    const authReq = req as AuthenticatedRequest;
    const { userId: clerkUserId } = authReq.authContext;
    const { orgId } = req.params;

    if (!orgId) {
      res.status(400).json({
        error: 'MissingOrgId',
        message: 'Organization ID is required',
      });
      return;
    }

    // Find the local user
    const user = await getUserByClerkId(clerkUserId);
    if (!user) {
      res.status(404).json({
        error: 'UserNotFound',
        message: 'User not found. Please sync your user account first.',
      });
      return;
    }

    // Get the organization
    const org = await getOrgById(orgId);
    if (!org) {
      res.status(404).json({
        error: 'OrgNotFound',
        message: 'Organization not found',
      });
      return;
    }

    // Check if user is a member
    const membership = await getMembership(user.id, orgId);
    if (!membership) {
      res.status(403).json({
        error: 'Forbidden',
        message: 'You are not a member of this organization',
      });
      return;
    }

    res.status(200).json({
      organization: {
        id: org.id,
        name: org.name,
        slug: org.slug,
        plan: org.plan,
        createdAt: org.createdAt,
        updatedAt: org.updatedAt,
      },
      membership: {
        id: membership.id,
        role: membership.role,
        createdAt: membership.createdAt,
      },
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to get organization';
    res.status(500).json({
      error: 'GetFailed',
      message,
    });
  }
}

// Debug endpoint to check what headers are being received
router.post('/debug', (req: Request, res: Response): void => {
  const auth = getAuth(req);
  res.json({
    headers: req.headers,
    authUserId: auth.userId,
    authOrgId: auth.orgId,
  });
});

// Wire up routes with requireAuth middleware
router.post('/sync', requireAuth, (req: Request, res: Response): void => {
  void syncOrgHandler(req, res);
});

router.get('/', requireAuth, (req: Request, res: Response): void => {
  void listOrgsHandler(req, res);
});

router.get('/:orgId', requireAuth, (req: Request, res: Response): void => {
  void getOrgHandler(req, res);
});

export { router as organizationsRouter };
