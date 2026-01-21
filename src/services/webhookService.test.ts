/**
 * Tests for webhook service
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  generateWebhookSecret,
  generateSignature,
  verifySignature,
  isValidWebhookUrl,
  areValidEvents,
  WEBHOOK_EVENTS,
} from './webhookService.js';

// Mock the database module
vi.mock('../db/index.js', () => ({
  getDb: vi.fn(() => ({
    select: vi.fn(() => ({
      from: vi.fn(() => ({
        where: vi.fn(() => ({
          limit: vi.fn(() => Promise.resolve([])),
          orderBy: vi.fn(() => ({
            limit: vi.fn(() => ({
              offset: vi.fn(() => Promise.resolve([])),
            })),
          })),
        })),
      })),
    })),
    insert: vi.fn(() => ({
      values: vi.fn(() => ({
        returning: vi.fn(() =>
          Promise.resolve([
            {
              id: 'webhook-uuid',
              projectId: 'project-uuid',
              url: 'https://example.com/webhook',
              secret: 'test-secret',
              events: ['run.completed'],
              active: true,
              createdAt: new Date(),
            },
          ])
        ),
      })),
    })),
    update: vi.fn(() => ({
      set: vi.fn(() => ({
        where: vi.fn(() => ({
          returning: vi.fn(() => Promise.resolve([{ id: 'updated-uuid' }])),
        })),
      })),
    })),
    delete: vi.fn(() => ({
      where: vi.fn(() => Promise.resolve()),
    })),
  })),
}));

describe('webhookService', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe('generateWebhookSecret', () => {
    it('should generate a 64-character hex string', () => {
      const secret = generateWebhookSecret();
      expect(secret).toHaveLength(64);
      expect(/^[0-9a-f]+$/.test(secret)).toBe(true);
    });

    it('should generate unique secrets', () => {
      const secret1 = generateWebhookSecret();
      const secret2 = generateWebhookSecret();
      expect(secret1).not.toBe(secret2);
    });
  });

  describe('generateSignature', () => {
    it('should generate sha256 signature', () => {
      const payload = '{"test": "data"}';
      const secret = 'test-secret';
      const signature = generateSignature(payload, secret);

      expect(signature).toMatch(/^sha256=[0-9a-f]{64}$/);
    });

    it('should generate consistent signatures for same input', () => {
      const payload = '{"test": "data"}';
      const secret = 'test-secret';

      const sig1 = generateSignature(payload, secret);
      const sig2 = generateSignature(payload, secret);

      expect(sig1).toBe(sig2);
    });

    it('should generate different signatures for different payloads', () => {
      const secret = 'test-secret';
      const sig1 = generateSignature('{"a": 1}', secret);
      const sig2 = generateSignature('{"a": 2}', secret);

      expect(sig1).not.toBe(sig2);
    });

    it('should generate different signatures for different secrets', () => {
      const payload = '{"test": "data"}';
      const sig1 = generateSignature(payload, 'secret1');
      const sig2 = generateSignature(payload, 'secret2');

      expect(sig1).not.toBe(sig2);
    });
  });

  describe('verifySignature', () => {
    it('should return true for valid signature', () => {
      const payload = '{"test": "data"}';
      const secret = 'test-secret';
      const signature = generateSignature(payload, secret);

      expect(verifySignature(payload, signature, secret)).toBe(true);
    });

    it('should return false for invalid signature', () => {
      const payload = '{"test": "data"}';
      const secret = 'test-secret';

      expect(verifySignature(payload, 'sha256=invalid', secret)).toBe(false);
    });

    it('should return false for wrong secret', () => {
      const payload = '{"test": "data"}';
      const signature = generateSignature(payload, 'secret1');

      expect(verifySignature(payload, signature, 'secret2')).toBe(false);
    });

    it('should return false for tampered payload', () => {
      const secret = 'test-secret';
      const signature = generateSignature('{"test": "data"}', secret);

      expect(verifySignature('{"test": "tampered"}', signature, secret)).toBe(
        false
      );
    });

    it('should return false for different length signatures', () => {
      const payload = '{"test": "data"}';
      const secret = 'test-secret';

      expect(verifySignature(payload, 'sha256=short', secret)).toBe(false);
    });
  });

  describe('isValidWebhookUrl', () => {
    it('should accept valid HTTPS URLs', () => {
      expect(isValidWebhookUrl('https://example.com/webhook')).toBe(true);
      expect(isValidWebhookUrl('https://api.example.com/hooks/123')).toBe(true);
      expect(isValidWebhookUrl('https://example.com:8080/webhook')).toBe(true);
    });

    it('should reject HTTP URLs for non-localhost', () => {
      expect(isValidWebhookUrl('http://example.com/webhook')).toBe(false);
      expect(isValidWebhookUrl('http://api.example.com/hooks')).toBe(false);
    });

    it('should accept HTTP localhost for development', () => {
      expect(isValidWebhookUrl('http://localhost:3000/webhook')).toBe(true);
      expect(isValidWebhookUrl('http://127.0.0.1:8080/hook')).toBe(true);
    });

    it('should accept HTTPS localhost', () => {
      expect(isValidWebhookUrl('https://localhost:3000/webhook')).toBe(true);
      expect(isValidWebhookUrl('https://127.0.0.1:8080/hook')).toBe(true);
    });

    it('should reject invalid URLs', () => {
      expect(isValidWebhookUrl('not-a-url')).toBe(false);
      expect(isValidWebhookUrl('')).toBe(false);
      expect(isValidWebhookUrl('ftp://example.com/webhook')).toBe(false);
    });
  });

  describe('areValidEvents', () => {
    it('should accept valid single event', () => {
      expect(areValidEvents(['run.started'])).toBe(true);
      expect(areValidEvents(['run.completed'])).toBe(true);
      expect(areValidEvents(['run.failed'])).toBe(true);
      expect(areValidEvents(['story.completed'])).toBe(true);
    });

    it('should accept multiple valid events', () => {
      expect(areValidEvents(['run.started', 'run.completed'])).toBe(true);
      expect(areValidEvents(WEBHOOK_EVENTS as unknown as string[])).toBe(true);
    });

    it('should reject invalid events', () => {
      expect(areValidEvents(['invalid.event'])).toBe(false);
      expect(areValidEvents(['run.started', 'invalid'])).toBe(false);
    });

    it('should reject empty array', () => {
      expect(areValidEvents([])).toBe(false);
    });

    it('should reject non-array input', () => {
      expect(areValidEvents(null as unknown as string[])).toBe(false);
      expect(areValidEvents(undefined as unknown as string[])).toBe(false);
      expect(areValidEvents('run.started' as unknown as string[])).toBe(false);
    });
  });

  describe('WEBHOOK_EVENTS', () => {
    it('should contain the expected events', () => {
      expect(WEBHOOK_EVENTS).toContain('run.started');
      expect(WEBHOOK_EVENTS).toContain('run.completed');
      expect(WEBHOOK_EVENTS).toContain('run.failed');
      expect(WEBHOOK_EVENTS).toContain('story.completed');
      expect(WEBHOOK_EVENTS).toHaveLength(4);
    });
  });
});
