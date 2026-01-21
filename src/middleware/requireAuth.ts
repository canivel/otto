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
}

/**
 * Extended Express Request with auth context
 */
export interface AuthenticatedRequest extends Request {
  auth: AuthContext;
}

/**
 * Middleware that requires a valid Clerk session
 * Returns 401 Unauthorized if session is missing or invalid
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
  (req as AuthenticatedRequest).auth = {
    userId: auth.userId,
    sessionId: auth.sessionId ?? '',
  };

  next();
}
