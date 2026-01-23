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

export { router as authRouter };
