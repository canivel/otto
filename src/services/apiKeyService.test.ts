/**
 * Tests for API key service
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  generateApiKey,
  hashApiKey,
  verifyApiKeyHash,
  maskApiKey,
} from './apiKeyService.js';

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
              id: 'api-key-uuid',
              userId: 'user-uuid',
              orgId: 'org-uuid',
              name: 'Test API Key',
              keyHash: 'hashed-key',
              lastUsedAt: null,
              expiresAt: null,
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

describe('apiKeyService', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe('generateApiKey', () => {
    it('should generate a key with otto_ prefix', () => {
      const key = generateApiKey();
      expect(key.startsWith('otto_')).toBe(true);
    });

    it('should generate a 69-character key (5 prefix + 64 hex)', () => {
      const key = generateApiKey();
      expect(key).toHaveLength(69); // "otto_" (5) + 64 hex chars
    });

    it('should generate unique keys', () => {
      const key1 = generateApiKey();
      const key2 = generateApiKey();
      expect(key1).not.toBe(key2);
    });

    it('should generate hex string after prefix', () => {
      const key = generateApiKey();
      const hexPart = key.slice(5); // Remove "otto_"
      expect(/^[0-9a-f]{64}$/.test(hexPart)).toBe(true);
    });
  });

  describe('hashApiKey', () => {
    it('should generate SHA-256 hash (64-character hex)', () => {
      const key = 'otto_test123';
      const hash = hashApiKey(key);
      expect(hash).toHaveLength(64);
      expect(/^[0-9a-f]{64}$/.test(hash)).toBe(true);
    });

    it('should generate consistent hashes for same input', () => {
      const key = 'otto_test123';
      const hash1 = hashApiKey(key);
      const hash2 = hashApiKey(key);
      expect(hash1).toBe(hash2);
    });

    it('should generate different hashes for different inputs', () => {
      const hash1 = hashApiKey('otto_key1');
      const hash2 = hashApiKey('otto_key2');
      expect(hash1).not.toBe(hash2);
    });
  });

  describe('verifyApiKeyHash', () => {
    it('should return true for matching key and hash', () => {
      const key = generateApiKey();
      const hash = hashApiKey(key);
      expect(verifyApiKeyHash(key, hash)).toBe(true);
    });

    it('should return false for non-matching key', () => {
      const key1 = generateApiKey();
      const key2 = generateApiKey();
      const hash = hashApiKey(key1);
      expect(verifyApiKeyHash(key2, hash)).toBe(false);
    });

    it('should return false for tampered hash', () => {
      const key = generateApiKey();
      const hash = hashApiKey(key);
      const tamperedHash = hash.replace(/[0-9a-f]/, 'x'); // Invalid hash
      expect(verifyApiKeyHash(key, tamperedHash)).toBe(false);
    });

    it('should return false for different length hashes', () => {
      const key = generateApiKey();
      expect(verifyApiKeyHash(key, 'short')).toBe(false);
    });

    it('should use timing-safe comparison', () => {
      // This test verifies the function doesn't throw on comparison
      const key = generateApiKey();
      const hash = hashApiKey(key);
      expect(() => verifyApiKeyHash(key, hash)).not.toThrow();
      expect(() => verifyApiKeyHash(key, 'invalid')).not.toThrow();
    });
  });

  describe('maskApiKey', () => {
    it('should mask the middle of a full key', () => {
      const key = 'otto_abcdef1234567890abcdef1234567890abcdef1234567890abcdef12345678';
      const masked = maskApiKey(key);
      expect(masked).toBe('otto_****...****5678');
    });

    it('should show only prefix and last 4 chars', () => {
      const key = generateApiKey();
      const masked = maskApiKey(key);
      expect(masked.startsWith('otto_****')).toBe(true);
      expect(masked.endsWith(key.slice(-4))).toBe(true);
    });

    it('should handle short keys gracefully', () => {
      const masked = maskApiKey('otto_ab');
      expect(masked).toBe('otto_****');
    });

    it('should handle empty string', () => {
      const masked = maskApiKey('');
      expect(masked).toBe('otto_****');
    });
  });
});
