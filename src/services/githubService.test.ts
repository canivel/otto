/**
 * Tests for GitHub service
 */

/* eslint-disable @typescript-eslint/no-unsafe-argument */
/* eslint-disable @typescript-eslint/no-explicit-any */
/* eslint-disable @typescript-eslint/no-unsafe-assignment */
/* eslint-disable @typescript-eslint/no-unsafe-member-access */
/* eslint-disable @typescript-eslint/unbound-method */
/* eslint-disable @typescript-eslint/explicit-function-return-type */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  getGitHubAppConfig,
  getInstallUrl,
} from './githubService.js';

describe('githubService', () => {
  const originalEnv = process.env;

  beforeEach(() => {
    vi.resetModules();
    process.env = { ...originalEnv };
  });

  afterEach(() => {
    process.env = originalEnv;
  });

  describe('getGitHubAppConfig', () => {
    it('should return null when GitHub App is not configured', () => {
      delete process.env['GITHUB_APP_ID'];
      delete process.env['GITHUB_PRIVATE_KEY'];
      delete process.env['GITHUB_CLIENT_ID'];
      delete process.env['GITHUB_CLIENT_SECRET'];

      const config = getGitHubAppConfig();
      expect(config).toBeNull();
    });

    it('should return null when only some env vars are set', () => {
      process.env['GITHUB_APP_ID'] = '12345';
      delete process.env['GITHUB_PRIVATE_KEY'];

      const config = getGitHubAppConfig();
      expect(config).toBeNull();
    });

    it('should return config when all env vars are set', () => {
      process.env['GITHUB_APP_ID'] = '12345';
      process.env['GITHUB_PRIVATE_KEY'] = '-----BEGIN RSA PRIVATE KEY-----\ntest\n-----END RSA PRIVATE KEY-----';
      process.env['GITHUB_CLIENT_ID'] = 'client_id_123';
      process.env['GITHUB_CLIENT_SECRET'] = 'client_secret_456';

      const config = getGitHubAppConfig();
      expect(config).not.toBeNull();
      expect(config?.appId).toBe('12345');
      expect(config?.clientId).toBe('client_id_123');
      expect(config?.clientSecret).toBe('client_secret_456');
    });

    it('should normalize escaped newlines in private key', () => {
      process.env['GITHUB_APP_ID'] = '12345';
      process.env['GITHUB_PRIVATE_KEY'] = '-----BEGIN RSA PRIVATE KEY-----\\ntest\\n-----END RSA PRIVATE KEY-----';
      process.env['GITHUB_CLIENT_ID'] = 'client_id_123';
      process.env['GITHUB_CLIENT_SECRET'] = 'client_secret_456';

      const config = getGitHubAppConfig();
      expect(config?.privateKey).toBe('-----BEGIN RSA PRIVATE KEY-----\ntest\n-----END RSA PRIVATE KEY-----');
    });
  });

  describe('getInstallUrl', () => {
    it('should throw error when GitHub App is not configured', () => {
      delete process.env['GITHUB_APP_ID'];
      delete process.env['GITHUB_PRIVATE_KEY'];
      delete process.env['GITHUB_CLIENT_ID'];
      delete process.env['GITHUB_CLIENT_SECRET'];

      expect(() => getInstallUrl()).toThrow('GitHub App is not configured');
    });

    it('should return install URL when configured', () => {
      process.env['GITHUB_APP_ID'] = '12345';
      process.env['GITHUB_PRIVATE_KEY'] = '-----BEGIN RSA PRIVATE KEY-----\ntest\n-----END RSA PRIVATE KEY-----';
      process.env['GITHUB_CLIENT_ID'] = 'client_id_123';
      process.env['GITHUB_CLIENT_SECRET'] = 'client_secret_456';

      const url = getInstallUrl();
      expect(url).toBe('https://github.com/apps');
    });
  });
});
