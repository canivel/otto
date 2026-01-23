import { describe, it, expect, vi } from 'vitest';
import request from 'supertest';

// Mock @clerk/express before importing app
vi.mock('@clerk/express', () => ({
  clerkMiddleware: vi.fn(
    () =>
      (
        _req: unknown,
        _res: unknown,
        next: () => void
      ): void =>
        next()
  ),
  clerkClient: {
    users: {
      getUser: vi.fn(),
    },
  },
  getAuth: vi.fn(() => ({
    userId: null,
    sessionId: null,
  })),
}));

// Import app after mocking
const { app } = await import('./index.js');

describe('Health Check', () => {
  it('should return ok status from /health endpoint', async () => {
    const response = await request(app).get('/health');

    expect(response.status).toBe(200);
    expect(response.body).toHaveProperty('status', 'ok');
    expect(response.body).toHaveProperty('timestamp');
  });

  it('should return welcome message from root endpoint', async () => {
    const response = await request(app).get('/');

    expect(response.status).toBe(200);
    expect(response.body).toHaveProperty('message', 'Otto Agent API');
  });
});
