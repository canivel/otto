/**
 * Tests for authentication middleware
 */

/* eslint-disable @typescript-eslint/no-unsafe-argument */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import express from 'express';
import { requireAuth, type AuthenticatedRequest } from './requireAuth.js';

// Mock @clerk/express getAuth function
vi.mock('@clerk/express', () => ({
  clerkMiddleware: vi.fn(
    () =>
      (_req: unknown, _res: unknown, next: () => void): void =>
        next()
  ),
  clerkClient: {
    users: {
      getUser: vi.fn(),
    },
  },
  getAuth: vi.fn(),
}));

import { getAuth } from '@clerk/express';

describe('requireAuth middleware', () => {
  let app: express.Application;

  beforeEach(() => {
    vi.clearAllMocks();
    app = express();
    app.use(express.json());
  });

  it('should return 401 when no session is present', async () => {
    // Mock getAuth to return no userId (signed out)
    vi.mocked(getAuth).mockReturnValue({
      userId: null,
      sessionId: null,
      sessionClaims: null,
      actor: null,
      orgId: null,
      orgRole: null,
      orgSlug: null,
      orgPermissions: null,
      factorVerificationAge: null,
      sessionStatus: null,
      tokenType: null,
      isAuthenticated: false,
      getToken: vi.fn(),
      has: vi.fn(),
      debug: vi.fn(),
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    } as any);

    app.get('/protected', requireAuth, (_req, res) => {
      res.json({ message: 'protected' });
    });

    const response = await request(app).get('/protected');

    expect(response.status).toBe(401);
    expect(response.body).toHaveProperty('error', 'Unauthorized');
    expect(response.body).toHaveProperty('message', 'Missing or invalid session');
  });

  it('should allow access when valid session is present', async () => {
    const mockUserId = 'user_123';
    const mockSessionId = 'sess_123';

    // Mock getAuth to return valid user (signed in)
    vi.mocked(getAuth).mockReturnValue({
      userId: mockUserId,
      sessionId: mockSessionId,
      sessionClaims: { sub: mockUserId },
      actor: null,
      orgId: null,
      orgRole: null,
      orgSlug: null,
      orgPermissions: null,
      factorVerificationAge: null,
      sessionStatus: 'active',
      tokenType: 'session',
      isAuthenticated: true,
      getToken: vi.fn(),
      has: vi.fn(),
      debug: vi.fn(),
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    } as any);

    app.get('/protected', requireAuth, (req, res) => {
      const authReq = req as AuthenticatedRequest;
      res.json({
        message: 'protected',
        userId: authReq.authContext.userId,
        sessionId: authReq.authContext.sessionId,
      });
    });

    const response = await request(app).get('/protected');

    expect(response.status).toBe(200);
    expect(response.body).toHaveProperty('message', 'protected');
    expect(response.body).toHaveProperty('userId', mockUserId);
    expect(response.body).toHaveProperty('sessionId', mockSessionId);
  });

  it('should attach auth context to request', async () => {
    const mockUserId = 'user_456';
    const mockSessionId = 'sess_456';

    vi.mocked(getAuth).mockReturnValue({
      userId: mockUserId,
      sessionId: mockSessionId,
      sessionClaims: { sub: mockUserId },
      actor: null,
      orgId: null,
      orgRole: null,
      orgSlug: null,
      orgPermissions: null,
      factorVerificationAge: null,
      sessionStatus: 'active',
      tokenType: 'session',
      isAuthenticated: true,
      getToken: vi.fn(),
      has: vi.fn(),
      debug: vi.fn(),
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    } as any);

    let capturedAuth: { userId: string; sessionId: string } | undefined;

    app.get('/protected', requireAuth, (req, res) => {
      const authReq = req as AuthenticatedRequest;
      capturedAuth = authReq.authContext;
      res.json({ success: true });
    });

    await request(app).get('/protected');

    expect(capturedAuth).toBeDefined();
    expect(capturedAuth?.userId).toBe(mockUserId);
    expect(capturedAuth?.sessionId).toBe(mockSessionId);
  });

  it('should handle null sessionId gracefully', async () => {
    const mockUserId = 'user_789';

    vi.mocked(getAuth).mockReturnValue({
      userId: mockUserId,
      sessionId: null,
      sessionClaims: null,
      actor: null,
      orgId: null,
      orgRole: null,
      orgSlug: null,
      orgPermissions: null,
      factorVerificationAge: null,
      sessionStatus: null,
      tokenType: null,
      isAuthenticated: false,
      getToken: vi.fn(),
      has: vi.fn(),
      debug: vi.fn(),
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    } as any);

    app.get('/protected', requireAuth, (req, res) => {
      const authReq = req as AuthenticatedRequest;
      res.json({
        userId: authReq.authContext.userId,
        sessionId: authReq.authContext.sessionId,
      });
    });

    const response = await request(app).get('/protected');

    expect(response.status).toBe(200);
    expect(response.body).toHaveProperty('userId', mockUserId);
    expect(response.body).toHaveProperty('sessionId', '');
  });
});
