/**
 * API Keys routes tests
 */

/* eslint-disable @typescript-eslint/no-unsafe-argument */
/* eslint-disable @typescript-eslint/no-explicit-any */
/* eslint-disable @typescript-eslint/no-unsafe-assignment */
/* eslint-disable @typescript-eslint/no-unsafe-member-access */
/* eslint-disable @typescript-eslint/explicit-function-return-type */

import { describe, it, expect, beforeEach, vi, type Mock } from 'vitest';
import request from 'supertest';
import express from 'express';
import { apiKeysRouter } from './apiKeys.js';

// Mock the dependencies
vi.mock('../middleware/orgContext.js', () => ({
  requireOrgContext: (
    req: import('express').Request,
    _res: import('express').Response,
    next: import('express').NextFunction
  ) => {
    const orgReq = req as any;
    orgReq.user = {
      id: 'user-uuid',
      email: 'test@example.com',
      name: 'Test User',
      clerkUserId: 'clerk-user-id',
      avatarUrl: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    };
    orgReq.org = {
      id: 'org-uuid',
      name: 'Test Org',
      slug: 'test-org',
      clerkOrgId: 'clerk-org-id',
      stripeCustomerId: null,
      plan: 'free',
      createdAt: new Date(),
      updatedAt: new Date(),
    };
    orgReq.membership = {
      id: 'membership-uuid',
      orgId: 'org-uuid',
      userId: 'user-uuid',
      role: 'admin',
      createdAt: new Date(),
    };
    next();
  },
}));

vi.mock('../services/apiKeyService.js');

import {
  listApiKeys,
  createApiKey,
  deleteApiKey,
} from '../services/apiKeyService.js';

describe('apiKeys routes', () => {
  let app: express.Application;

  beforeEach(() => {
    vi.resetAllMocks();
    app = express();
    app.use(express.json());
    app.use('/api/api-keys', apiKeysRouter);
  });

  const mockApiKey = {
    id: 'api-key-uuid',
    userId: 'user-uuid',
    orgId: 'org-uuid',
    name: 'Test API Key',
    keyHash: 'hashed-key',
    lastUsedAt: null,
    expiresAt: null,
    createdAt: new Date('2026-01-01T00:00:00.000Z'),
  };

  const mockMaskedApiKey = {
    id: 'api-key-uuid',
    userId: 'user-uuid',
    orgId: 'org-uuid',
    name: 'Test API Key',
    maskedKey: 'otto_****...****',
    lastUsedAt: null,
    expiresAt: null,
    createdAt: new Date('2026-01-01T00:00:00.000Z'),
  };

  describe('GET /api/api-keys', () => {
    it('should list API keys for the user', async () => {
      (listApiKeys as Mock).mockResolvedValue({
        apiKeys: [mockMaskedApiKey],
        total: 1,
        limit: 20,
        offset: 0,
      });

      const response = await request(app).get('/api/api-keys');

      expect(response.status).toBe(200);
      expect(response.body.apiKeys).toHaveLength(1);
      expect(response.body.apiKeys[0].id).toBe('api-key-uuid');
      expect(response.body.apiKeys[0].name).toBe('Test API Key');
      expect(response.body.apiKeys[0].maskedKey).toBe('otto_****...****');
      expect(response.body.pagination.total).toBe(1);
    });

    it('should respect pagination params', async () => {
      (listApiKeys as Mock).mockResolvedValue({
        apiKeys: [],
        total: 100,
        limit: 10,
        offset: 20,
      });

      await request(app).get('/api/api-keys?limit=10&offset=20');

      expect(listApiKeys).toHaveBeenCalledWith({
        userId: 'user-uuid',
        orgId: 'org-uuid',
        limit: 10,
        offset: 20,
      });
    });

    it('should clamp limit to max 100', async () => {
      (listApiKeys as Mock).mockResolvedValue({
        apiKeys: [],
        total: 0,
        limit: 100,
        offset: 0,
      });

      await request(app).get('/api/api-keys?limit=200');

      expect(listApiKeys).toHaveBeenCalledWith({
        userId: 'user-uuid',
        orgId: 'org-uuid',
        limit: 100,
        offset: 0,
      });
    });

    it('should handle empty results', async () => {
      (listApiKeys as Mock).mockResolvedValue({
        apiKeys: [],
        total: 0,
        limit: 20,
        offset: 0,
      });

      const response = await request(app).get('/api/api-keys');

      expect(response.status).toBe(200);
      expect(response.body.apiKeys).toHaveLength(0);
      expect(response.body.pagination.total).toBe(0);
      expect(response.body.pagination.hasMore).toBe(false);
    });
  });

  describe('POST /api/api-keys', () => {
    it('should create an API key and return the full key', async () => {
      (createApiKey as Mock).mockResolvedValue({
        key: 'otto_abcdef1234567890abcdef1234567890abcdef1234567890abcdef12345678',
        apiKey: mockApiKey,
      });

      const response = await request(app)
        .post('/api/api-keys')
        .send({ name: 'My API Key' });

      expect(response.status).toBe(201);
      expect(response.body.apiKey.id).toBe('api-key-uuid');
      expect(response.body.apiKey.name).toBe('Test API Key');
      // Full key should be returned on creation
      expect(response.body.apiKey.key).toBe(
        'otto_abcdef1234567890abcdef1234567890abcdef1234567890abcdef12345678'
      );
      expect(response.body.warning).toContain('will not be shown again');
    });

    it('should return 400 for missing name', async () => {
      const response = await request(app).post('/api/api-keys').send({});

      expect(response.status).toBe(400);
      expect(response.body.error).toBe('ValidationError');
      expect(response.body.message).toContain('name');
    });

    it('should return 400 for empty name', async () => {
      const response = await request(app)
        .post('/api/api-keys')
        .send({ name: '   ' });

      expect(response.status).toBe(400);
      expect(response.body.error).toBe('ValidationError');
    });

    it('should return 400 for name too long', async () => {
      const longName = 'a'.repeat(256);
      const response = await request(app)
        .post('/api/api-keys')
        .send({ name: longName });

      expect(response.status).toBe(400);
      expect(response.body.error).toBe('ValidationError');
      expect(response.body.message).toContain('255 characters');
    });

    it('should accept expiresAt date', async () => {
      const futureDate = new Date();
      futureDate.setDate(futureDate.getDate() + 30);

      (createApiKey as Mock).mockResolvedValue({
        key: 'otto_test123',
        apiKey: { ...mockApiKey, expiresAt: futureDate },
      });

      const response = await request(app)
        .post('/api/api-keys')
        .send({ name: 'Expiring Key', expiresAt: futureDate.toISOString() });

      expect(response.status).toBe(201);
      expect(createApiKey).toHaveBeenCalledWith(
        expect.objectContaining({
          name: 'Expiring Key',
          expiresAt: expect.any(Date),
        }),
        expect.any(Object)
      );
    });

    it('should return 400 for invalid expiresAt format', async () => {
      const response = await request(app)
        .post('/api/api-keys')
        .send({ name: 'Test Key', expiresAt: 'not-a-date' });

      expect(response.status).toBe(400);
      expect(response.body.error).toBe('ValidationError');
      expect(response.body.message).toContain('date format');
    });

    it('should return 400 for past expiresAt date', async () => {
      const pastDate = new Date();
      pastDate.setDate(pastDate.getDate() - 1);

      const response = await request(app)
        .post('/api/api-keys')
        .send({ name: 'Test Key', expiresAt: pastDate.toISOString() });

      expect(response.status).toBe(400);
      expect(response.body.error).toBe('ValidationError');
      expect(response.body.message).toContain('future date');
    });
  });

  describe('DELETE /api/api-keys/:id', () => {
    it('should delete an API key', async () => {
      (deleteApiKey as Mock).mockResolvedValue(true);

      const response = await request(app).delete('/api/api-keys/api-key-uuid');

      expect(response.status).toBe(200);
      expect(response.body.success).toBe(true);
      expect(response.body.message).toContain('revoked');
    });

    it('should return 404 if API key not found', async () => {
      (deleteApiKey as Mock).mockResolvedValue(false);

      const response = await request(app).delete(
        '/api/api-keys/nonexistent-uuid'
      );

      expect(response.status).toBe(404);
      expect(response.body.error).toBe('NotFound');
    });

    it('should pass correct params to deleteApiKey', async () => {
      (deleteApiKey as Mock).mockResolvedValue(true);

      await request(app).delete('/api/api-keys/api-key-uuid');

      expect(deleteApiKey).toHaveBeenCalledWith(
        'api-key-uuid',
        'user-uuid',
        expect.objectContaining({
          userId: 'user-uuid',
          orgId: 'org-uuid',
        })
      );
    });
  });
});
