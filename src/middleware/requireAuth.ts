/**
 * Require authentication middleware
 * Validates Clerk session and attaches user to request
 */

import { Request, Response, NextFunction } from 'express';
import { getAuth } from '@clerk/express';

/**
 * Auth context attached to request by requireAuth middleware
 */
export interface AuthContext {
  userId: string;
  sessionId: string;
  orgId: string | null;
  orgRole: string | null;
}

/**
 * Extended Express Request with auth context
 * Note: We use 'authContext' instead of 'auth' to avoid conflicting with Clerk's req.auth
 */
export interface AuthenticatedRequest extends Request {
  authContext: AuthContext;
}

/**
 * Middleware that requires a valid Clerk session
 * Returns 401 Unauthorized if session is missing or invalid
 * Extracts active organization info from Clerk session if present
 */
export function requireAuth(
  req: Request,
  res: Response,
  next: NextFunction
): void {
  const auth = getAuth(req);

  if (!auth.userId) {
    res.status(401).json({
      error: 'Unauthorized',
      message: 'Missing or invalid session',
    });
    return;
  }

  // Attach auth context to request for downstream handlers
  // Includes orgId and orgRole from Clerk session if user has an active organization
  // Note: We use 'authContext' to avoid overwriting Clerk's req.auth which getAuth() needs
  (req as AuthenticatedRequest).authContext = {
    userId: auth.userId,
    sessionId: auth.sessionId ?? '',
    orgId: auth.orgId ?? null,
    orgRole: auth.orgRole ?? null,
  };

  next();
}
