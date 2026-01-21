/**
 * Webhooks routes tests
 */

/* eslint-disable @typescript-eslint/no-unsafe-argument */
/* eslint-disable @typescript-eslint/no-explicit-any */
/* eslint-disable @typescript-eslint/no-unsafe-assignment */
/* eslint-disable @typescript-eslint/no-unsafe-member-access */
/* eslint-disable @typescript-eslint/explicit-function-return-type */

import { describe, it, expect, beforeEach, vi, type Mock } from 'vitest';
import request from 'supertest';
import express from 'express';
import { webhooksRouter } from './webhooks.js';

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

vi.mock('../services/projectService.js');
vi.mock('../services/webhookService.js');

import { getProjectByIdInOrg } from '../services/projectService.js';
import {
  listWebhooks,
  getWebhookByIdInProject,
  createWebhook,
  updateWebhook,
  deleteWebhook,
  getDeliveryHistory,
} from '../services/webhookService.js';

describe('webhooks routes', () => {
  let app: express.Application;

  beforeEach(() => {
    vi.resetAllMocks();
    app = express();
    app.use(express.json());
    app.use('/api/projects/:projectId/webhooks', webhooksRouter);
  });

  const mockProject = {
    id: 'project-uuid',
    orgId: 'org-uuid',
    name: 'Test Project',
    slug: 'test-project',
  };

  const mockWebhook = {
    id: 'webhook-uuid',
    projectId: 'project-uuid',
    url: 'https://example.com/webhook',
    secret: 'test-secret-64-chars-long-0123456789abcdef0123456789abcdef',
    events: ['run.completed'],
    active: true,
    createdAt: new Date('2026-01-01T00:00:00.000Z'),
  };

  const mockDelivery = {
    id: 'delivery-uuid',
    webhookId: 'webhook-uuid',
    event: 'run.completed',
    payload: { event: 'run.completed', data: {} },
    responseStatus: 200,
    responseBody: 'OK',
    deliveredAt: new Date('2026-01-01T00:00:00.000Z'),
  };

  describe('GET /api/projects/:projectId/webhooks', () => {
    it('should list webhooks for a project', async () => {
      (getProjectByIdInOrg as Mock).mockResolvedValue(mockProject);
      (listWebhooks as Mock).mockResolvedValue({
        webhooks: [mockWebhook],
        total: 1,
        limit: 20,
        offset: 0,
      });

      const response = await request(app).get(
        '/api/projects/project-uuid/webhooks'
      );

      expect(response.status).toBe(200);
      expect(response.body.webhooks).toHaveLength(1);
      expect(response.body.webhooks[0].id).toBe('webhook-uuid');
      expect(response.body.webhooks[0].url).toBe('https://example.com/webhook');
      // Secret should not be returned in list
      expect(response.body.webhooks[0].secret).toBeUndefined();
      expect(response.body.pagination.total).toBe(1);
    });

    it('should return 404 if project not found', async () => {
      (getProjectByIdInOrg as Mock).mockResolvedValue(null);

      const response = await request(app).get(
        '/api/projects/project-uuid/webhooks'
      );

      expect(response.status).toBe(404);
      expect(response.body.error).toBe('NotFound');
    });

    it('should respect pagination params', async () => {
      (getProjectByIdInOrg as Mock).mockResolvedValue(mockProject);
      (listWebhooks as Mock).mockResolvedValue({
        webhooks: [],
        total: 100,
        limit: 10,
        offset: 20,
      });

      await request(app).get(
        '/api/projects/project-uuid/webhooks?limit=10&offset=20'
      );

      expect(listWebhooks).toHaveBeenCalledWith({
        projectId: 'project-uuid',
        limit: 10,
        offset: 20,
      });
    });
  });

  describe('POST /api/projects/:projectId/webhooks', () => {
    it('should create a webhook', async () => {
      (getProjectByIdInOrg as Mock).mockResolvedValue(mockProject);
      (createWebhook as Mock).mockResolvedValue(mockWebhook);

      const response = await request(app)
        .post('/api/projects/project-uuid/webhooks')
        .send({
          url: 'https://example.com/webhook',
          events: ['run.completed'],
        });

      expect(response.status).toBe(201);
      expect(response.body.webhook.id).toBe('webhook-uuid');
      expect(response.body.webhook.url).toBe('https://example.com/webhook');
      // Secret should be returned on creation
      expect(response.body.webhook.secret).toBe(mockWebhook.secret);
    });

    it('should return 400 for missing URL', async () => {
      (getProjectByIdInOrg as Mock).mockResolvedValue(mockProject);

      const response = await request(app)
        .post('/api/projects/project-uuid/webhooks')
        .send({
          events: ['run.completed'],
        });

      expect(response.status).toBe(400);
      expect(response.body.error).toBe('ValidationError');
      expect(response.body.message).toContain('URL');
    });

    it('should return 400 for missing events', async () => {
      (getProjectByIdInOrg as Mock).mockResolvedValue(mockProject);

      const response = await request(app)
        .post('/api/projects/project-uuid/webhooks')
        .send({
          url: 'https://example.com/webhook',
        });

      expect(response.status).toBe(400);
      expect(response.body.error).toBe('ValidationError');
      expect(response.body.message).toContain('events');
    });

    it('should return 400 for invalid URL', async () => {
      (getProjectByIdInOrg as Mock).mockResolvedValue(mockProject);
      const error = new Error('Invalid webhook URL') as Error & {
        code: string;
      };
      error.code = 'INVALID_URL';
      (createWebhook as Mock).mockRejectedValue(error);

      const response = await request(app)
        .post('/api/projects/project-uuid/webhooks')
        .send({
          url: 'http://insecure-url.com/webhook',
          events: ['run.completed'],
        });

      expect(response.status).toBe(400);
      expect(response.body.error).toBe('InvalidUrl');
    });

    it('should return 400 for invalid events', async () => {
      (getProjectByIdInOrg as Mock).mockResolvedValue(mockProject);
      const error = new Error('Invalid webhook events') as Error & {
        code: string;
      };
      error.code = 'INVALID_EVENTS';
      (createWebhook as Mock).mockRejectedValue(error);

      const response = await request(app)
        .post('/api/projects/project-uuid/webhooks')
        .send({
          url: 'https://example.com/webhook',
          events: ['invalid.event'],
        });

      expect(response.status).toBe(400);
      expect(response.body.error).toBe('InvalidEvents');
    });

    it('should return 404 if project not found', async () => {
      (getProjectByIdInOrg as Mock).mockResolvedValue(null);

      const response = await request(app)
        .post('/api/projects/project-uuid/webhooks')
        .send({
          url: 'https://example.com/webhook',
          events: ['run.completed'],
        });

      expect(response.status).toBe(404);
      expect(response.body.error).toBe('NotFound');
    });
  });

  describe('GET /api/projects/:projectId/webhooks/:id', () => {
    it('should get a webhook by ID', async () => {
      (getProjectByIdInOrg as Mock).mockResolvedValue(mockProject);
      (getWebhookByIdInProject as Mock).mockResolvedValue(mockWebhook);

      const response = await request(app).get(
        '/api/projects/project-uuid/webhooks/webhook-uuid'
      );

      expect(response.status).toBe(200);
      expect(response.body.webhook.id).toBe('webhook-uuid');
      // Secret should not be returned in get
      expect(response.body.webhook.secret).toBeUndefined();
    });

    it('should return 404 if webhook not found', async () => {
      (getProjectByIdInOrg as Mock).mockResolvedValue(mockProject);
      (getWebhookByIdInProject as Mock).mockResolvedValue(null);

      const response = await request(app).get(
        '/api/projects/project-uuid/webhooks/webhook-uuid'
      );

      expect(response.status).toBe(404);
      expect(response.body.error).toBe('NotFound');
    });
  });

  describe('PATCH /api/projects/:projectId/webhooks/:id', () => {
    it('should update a webhook', async () => {
      (getProjectByIdInOrg as Mock).mockResolvedValue(mockProject);
      (updateWebhook as Mock).mockResolvedValue({
        ...mockWebhook,
        url: 'https://example.com/new-webhook',
      });

      const response = await request(app)
        .patch('/api/projects/project-uuid/webhooks/webhook-uuid')
        .send({
          url: 'https://example.com/new-webhook',
        });

      expect(response.status).toBe(200);
      expect(response.body.webhook.url).toBe('https://example.com/new-webhook');
    });

    it('should return 404 if webhook not found', async () => {
      (getProjectByIdInOrg as Mock).mockResolvedValue(mockProject);
      const error = new Error('Webhook not found') as Error & { code: string };
      error.code = 'NOT_FOUND';
      (updateWebhook as Mock).mockRejectedValue(error);

      const response = await request(app)
        .patch('/api/projects/project-uuid/webhooks/webhook-uuid')
        .send({
          url: 'https://example.com/new-webhook',
        });

      expect(response.status).toBe(404);
      expect(response.body.error).toBe('NotFound');
    });

    it('should return 400 for invalid URL', async () => {
      (getProjectByIdInOrg as Mock).mockResolvedValue(mockProject);
      const error = new Error('Invalid webhook URL') as Error & {
        code: string;
      };
      error.code = 'INVALID_URL';
      (updateWebhook as Mock).mockRejectedValue(error);

      const response = await request(app)
        .patch('/api/projects/project-uuid/webhooks/webhook-uuid')
        .send({
          url: 'http://insecure-url.com/webhook',
        });

      expect(response.status).toBe(400);
      expect(response.body.error).toBe('InvalidUrl');
    });
  });

  describe('DELETE /api/projects/:projectId/webhooks/:id', () => {
    it('should delete a webhook', async () => {
      (getProjectByIdInOrg as Mock).mockResolvedValue(mockProject);
      (deleteWebhook as Mock).mockResolvedValue(true);

      const response = await request(app).delete(
        '/api/projects/project-uuid/webhooks/webhook-uuid'
      );

      expect(response.status).toBe(200);
      expect(response.body.success).toBe(true);
    });

    it('should return 404 if webhook not found', async () => {
      (getProjectByIdInOrg as Mock).mockResolvedValue(mockProject);
      (deleteWebhook as Mock).mockResolvedValue(false);

      const response = await request(app).delete(
        '/api/projects/project-uuid/webhooks/webhook-uuid'
      );

      expect(response.status).toBe(404);
      expect(response.body.error).toBe('NotFound');
    });
  });

  describe('GET /api/projects/:projectId/webhooks/:id/deliveries', () => {
    it('should get webhook deliveries', async () => {
      (getProjectByIdInOrg as Mock).mockResolvedValue(mockProject);
      (getWebhookByIdInProject as Mock).mockResolvedValue(mockWebhook);
      (getDeliveryHistory as Mock).mockResolvedValue([mockDelivery]);

      const response = await request(app).get(
        '/api/projects/project-uuid/webhooks/webhook-uuid/deliveries'
      );

      expect(response.status).toBe(200);
      expect(response.body.deliveries).toHaveLength(1);
      expect(response.body.deliveries[0].id).toBe('delivery-uuid');
      expect(response.body.deliveries[0].event).toBe('run.completed');
    });

    it('should return 404 if webhook not found', async () => {
      (getProjectByIdInOrg as Mock).mockResolvedValue(mockProject);
      (getWebhookByIdInProject as Mock).mockResolvedValue(null);

      const response = await request(app).get(
        '/api/projects/project-uuid/webhooks/webhook-uuid/deliveries'
      );

      expect(response.status).toBe(404);
      expect(response.body.error).toBe('NotFound');
    });

    it('should respect pagination params', async () => {
      (getProjectByIdInOrg as Mock).mockResolvedValue(mockProject);
      (getWebhookByIdInProject as Mock).mockResolvedValue(mockWebhook);
      (getDeliveryHistory as Mock).mockResolvedValue([]);

      await request(app).get(
        '/api/projects/project-uuid/webhooks/webhook-uuid/deliveries?limit=10&offset=20'
      );

      expect(getDeliveryHistory).toHaveBeenCalledWith('webhook-uuid', 10, 20);
    });
  });
});
