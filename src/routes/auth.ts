/**
 * Authentication routes
 * Handles auth-related API endpoints including user sync
 */

import { Router, Request, Response } from 'express';
import { clerkClient } from '@clerk/express';
import { requireAuth, type AuthenticatedRequest } from '../middleware/requireAuth.js';
import { syncUserFromClerk, type ClerkUserData } from '../services/userService.js';

const router = Router();

/**
 * Sync user handler implementation
 */
async function syncUserHandler(req: Request, res: Response): Promise<void> {
  try {
    const authReq = req as AuthenticatedRequest;
    const { userId: clerkUserId } = authReq.authContext;

    // Fetch full user data from Clerk
    const clerkUser = await clerkClient.users.getUser(clerkUserId);

    // Prepare data for sync
    const clerkData: ClerkUserData = {
      clerkUserId: clerkUser.id,
      email:
        clerkUser.emailAddresses.find(
          (e) => e.id === clerkUser.primaryEmailAddressId
        )?.emailAddress ?? clerkUser.emailAddresses[0]?.emailAddress ?? '',
      name:
        [clerkUser.firstName, clerkUser.lastName].filter(Boolean).join(' ') ||
        null,
      avatarUrl: clerkUser.imageUrl ?? null,
    };

    // Sync to local database
    const { user, created } = await syncUserFromClerk(clerkData);

    res.status(created ? 201 : 200).json({
      user: {
        id: user.id,
        email: user.email,
        name: user.name,
        avatarUrl: user.avatarUrl,
        createdAt: user.createdAt,
        updatedAt: user.updatedAt,
      },
      created,
    });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : 'Failed to sync user';
    res.status(500).json({
      error: 'SyncFailed',
      message,
    });
  }
}

/**
 * POST /api/auth/sync
 * Sync the authenticated user to the local database
 * Called after Clerk login to ensure local user record exists
 */
router.post('/sync', requireAuth, (req: Request, res: Response): void => {
  void syncUserHandler(req, res);
});

/**
 * POST /api/auth/desktop-callback
 * Exchange Clerk session token for a desktop client auth token
 * Used by the credential sync desktop client OAuth flow
 */
router.post('/desktop-callback', requireAuth, (req: Request, res: Response): void => {
  void handleDesktopCallback(req, res);
});

async function handleDesktopCallback(req: Request, res: Response): Promise<void> {
  try {
    const authReq = req as AuthenticatedRequest;
    const { userId: clerkUserId } = authReq.authContext;

    // Get the state parameter (for CSRF validation on client side)
    const { state } = req.body;
    if (!state) {
      res.status(400).json({ error: 'Missing state parameter' });
      return;
    }

    // Fetch user info
    const clerkUser = await clerkClient.users.getUser(clerkUserId);

    // Sync user to local database
    const { user } = await syncUserFromClerk({
      clerkUserId: clerkUser.id,
      email:
        clerkUser.emailAddresses.find((e) => e.id === clerkUser.primaryEmailAddressId)
          ?.emailAddress ?? clerkUser.emailAddresses[0]?.emailAddress ?? '',
      name: [clerkUser.firstName, clerkUser.lastName].filter(Boolean).join(' ') || null,
      avatarUrl: clerkUser.imageUrl ?? null,
    });

    // Get user's organization(s)
    const { getOrgsForUser } = await import('../services/organizationService.js');
    const orgs = await getOrgsForUser(user.id);

    if (orgs.length === 0) {
      res.status(400).json({
        error: 'No organization found. Please create or join an organization first.',
      });
      return;
    }

    // Use first org (desktop client can switch later if needed)
    const primaryOrg = orgs[0];
    if (!primaryOrg) {
      res.status(400).json({
        error: 'No organization found',
        details: 'User must belong to at least one organization',
      });
      return;
    }

    // Generate a session token for the desktop client
    // For simplicity, we'll use the Clerk session token with org context
    // In production, you might want to create a separate token system
    const sessionToken = authReq.headers.authorization?.replace('Bearer ', '') ?? '';

    res.json({
      sessionToken,
      orgId: primaryOrg.id, // Use the internal org ID
      userId: user.id,
      email: user.email,
      state, // Echo back for client validation
    });
  } catch (error) {
    console.error('[Auth] Desktop callback error:', error);
    res.status(500).json({
      error: 'Authentication failed',
      details: error instanceof Error ? error.message : 'Unknown error',
    });
  }
}

export { router as authRouter };
