/**
 * Tests for WebSocket server
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { createServer, Server as HttpServer } from 'http';
import WebSocket from 'ws';

// Mock @clerk/express verifyToken
vi.mock('@clerk/express', () => ({
  verifyToken: vi.fn(),
  clerkMiddleware: vi.fn(
    () =>
      (_req: unknown, _res: unknown, next: () => void): void =>
        next()
  ),
  getAuth: vi.fn(),
}));

// Mock database
vi.mock('../db/index.js', () => ({
  getDb: vi.fn(() => ({
    select: vi.fn().mockReturnThis(),
    from: vi.fn().mockReturnThis(),
    innerJoin: vi.fn().mockReturnThis(),
    where: vi.fn().mockReturnThis(),
    limit: vi.fn().mockResolvedValue([]),
  })),
}));

import { verifyToken } from '@clerk/express';
import { OttoWebSocketServer, type WebSocketMessage } from './index.js';

describe('OttoWebSocketServer', () => {
  let httpServer: HttpServer;
  let wsServer: OttoWebSocketServer;
  const testPort = 3099;

  beforeEach(() => {
    vi.clearAllMocks();
    httpServer = createServer();
    wsServer = new OttoWebSocketServer(httpServer);
  });

  afterEach(async () => {
    wsServer.close();
    await new Promise<void>((resolve) => {
      httpServer.close(() => resolve());
    });
  });

  function startServer(): Promise<void> {
    return new Promise((resolve) => {
      httpServer.listen(testPort, () => resolve());
    });
  }

  describe('connection authentication', () => {
    it('should reject connection without token', async () => {
      await startServer();

      const closePromise = new Promise<{ code: number; reason: string }>((resolve) => {
        const ws = new WebSocket(`ws://localhost:${testPort}/ws`);
        ws.on('close', (code, reason) => {
          resolve({ code, reason: reason.toString() });
        });
      });

      const { code, reason } = await closePromise;

      expect(code).toBe(4001);
      expect(reason).toBe('Authentication required');
    });

    it('should reject connection with invalid token', async () => {
      await startServer();

      // Mock verifyToken to throw error
      vi.mocked(verifyToken).mockRejectedValue(new Error('Invalid token'));

      const closePromise = new Promise<{ code: number; reason: string }>((resolve) => {
        const ws = new WebSocket(`ws://localhost:${testPort}/ws?token=invalid_token`);
        ws.on('close', (code, reason) => {
          resolve({ code, reason: reason.toString() });
        });
      });

      const { code, reason } = await closePromise;

      expect(code).toBe(4003);
      expect(reason).toBe('Invalid token');
    });

    it('should reject connection when user not found in database', async () => {
      await startServer();

      // Set CLERK_SECRET_KEY for the test
      const originalKey = process.env['CLERK_SECRET_KEY'];
      process.env['CLERK_SECRET_KEY'] = 'sk_test_mock_key';

      // Mock verifyToken to return valid token
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      vi.mocked(verifyToken).mockResolvedValue({
        sub: 'user_123',
        sid: 'sess_123',
        __raw: 'mock_token',
        iss: 'https://clerk.dev',
        aud: 'test',
        exp: Date.now() / 1000 + 3600,
        iat: Date.now() / 1000,
        nbf: Date.now() / 1000,
      } as unknown as ReturnType<typeof verifyToken> extends Promise<infer T> ? T : never);

      // Database mock already returns empty array (user not found)

      const closePromise = new Promise<{ code: number; reason: string }>((resolve) => {
        const ws = new WebSocket(`ws://localhost:${testPort}/ws?token=valid_token`);
        ws.on('close', (code, reason) => {
          resolve({ code, reason: reason.toString() });
        });
      });

      const { code, reason } = await closePromise;

      // Restore env
      if (originalKey) {
        process.env['CLERK_SECRET_KEY'] = originalKey;
      } else {
        delete process.env['CLERK_SECRET_KEY'];
      }

      expect(code).toBe(4004);
      expect(reason).toBe('User not found');
    });
  });

  describe('broadcast functionality', () => {
    it('should broadcast to org room', () => {
      // Set up a mock room with clients
      // Since we can't easily test with real authenticated clients,
      // we verify the broadcast method doesn't throw
      expect(() => {
        wsServer.broadcastToOrg('org-123', 'test.event', { foo: 'bar' });
      }).not.toThrow();
    });

    it('should broadcast to project room', () => {
      expect(() => {
        wsServer.broadcastToProject('project-123', 'test.event', { foo: 'bar' });
      }).not.toThrow();
    });

    it('should broadcast to run room', () => {
      expect(() => {
        wsServer.broadcastToRun('run-123', 'test.event', { foo: 'bar' });
      }).not.toThrow();
    });
  });

  describe('room management', () => {
    it('should return empty rooms initially', () => {
      expect(wsServer.getRooms()).toEqual([]);
    });

    it('should return zero clients initially', () => {
      expect(wsServer.getClientCount()).toBe(0);
    });

    it('should return zero room client count for non-existent room', () => {
      expect(wsServer.getRoomClientCount('org:test')).toBe(0);
    });
  });

  describe('server lifecycle', () => {
    it('should close cleanly', () => {
      expect(() => {
        wsServer.close();
      }).not.toThrow();
    });

    it('should handle double close', () => {
      wsServer.close();
      expect(() => {
        wsServer.close();
      }).not.toThrow();
    });
  });
});

describe('WebSocket message types', () => {
  it('should have correct message type structure', () => {
    const subscribeMsg: WebSocketMessage = {
      type: 'subscribe',
      room: 'org:123',
    };

    expect(subscribeMsg.type).toBe('subscribe');
    expect(subscribeMsg.room).toBe('org:123');
  });

  it('should support error messages', () => {
    const errorMsg: WebSocketMessage = {
      type: 'error',
      error: 'Test error',
    };

    expect(errorMsg.type).toBe('error');
    expect(errorMsg.error).toBe('Test error');
  });

  it('should support broadcast messages', () => {
    const broadcastMsg: WebSocketMessage = {
      type: 'broadcast',
      room: 'project:456',
      data: { eventType: 'run.started', payload: { runId: 'run-789' } },
    };

    expect(broadcastMsg.type).toBe('broadcast');
    expect(broadcastMsg.room).toBe('project:456');
    expect(broadcastMsg.data).toEqual({
      eventType: 'run.started',
      payload: { runId: 'run-789' },
    });
  });
});
