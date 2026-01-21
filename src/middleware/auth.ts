/**
 * Clerk authentication middleware
 * Provides Express middleware for Clerk session handling
 */

import { clerkMiddleware } from '@clerk/express';

/**
 * Clerk middleware that handles authentication
 * Attaches Clerk's auth() context to the request
 */
export const authMiddleware = clerkMiddleware();

export { clerkMiddleware };
