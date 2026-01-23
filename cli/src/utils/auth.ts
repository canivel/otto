/**
 * CLI authentication utilities
 * Handles token storage and retrieval from ~/.otto-agent/config.json
 */

import { homedir } from 'os';
import { join } from 'path';
import { readFileSync, writeFileSync, mkdirSync, existsSync, unlinkSync } from 'fs';

/**
 * Configuration directory path
 */
const CONFIG_DIR = join(homedir(), '.otto-agent');

/**
 * Configuration file path
 */
const CONFIG_FILE = join(CONFIG_DIR, 'config.json');

/**
 * Stored configuration
 */
export interface OttoConfig {
  /** API key for authentication */
  apiKey?: string;
  /** API base URL (default: https://api.otto.dev) */
  apiUrl?: string;
  /** Currently selected organization ID */
  orgId?: string;
}

/**
 * Ensure the config directory exists
 */
function ensureConfigDir(): void {
  if (!existsSync(CONFIG_DIR)) {
    mkdirSync(CONFIG_DIR, { recursive: true, mode: 0o700 });
  }
}

/**
 * Load configuration from disk
 *
 * @returns Stored configuration or empty object if not found
 */
export function loadConfig(): OttoConfig {
  try {
    if (!existsSync(CONFIG_FILE)) {
      return {};
    }
    const content = readFileSync(CONFIG_FILE, 'utf-8');
    return JSON.parse(content) as OttoConfig;
  } catch {
    return {};
  }
}

/**
 * Save configuration to disk
 *
 * @param config - Configuration to save
 */
export function saveConfig(config: OttoConfig): void {
  ensureConfigDir();
  writeFileSync(CONFIG_FILE, JSON.stringify(config, null, 2), {
    mode: 0o600, // Read/write for owner only
  });
}

/**
 * Get the stored API key
 *
 * @returns API key or undefined if not authenticated
 */
export function getApiKey(): string | undefined {
  const config = loadConfig();
  return config.apiKey;
}

/**
 * Store an API key
 *
 * @param apiKey - API key to store
 */
export function setApiKey(apiKey: string): void {
  const config = loadConfig();
  config.apiKey = apiKey;
  saveConfig(config);
}

/**
 * Get the API base URL
 *
 * @returns API URL or default
 */
export function getApiUrl(): string {
  const config = loadConfig();
  return config.apiUrl ?? 'https://api.otto.dev';
}

/**
 * Set the API base URL
 *
 * @param apiUrl - API URL to store
 */
export function setApiUrl(apiUrl: string): void {
  const config = loadConfig();
  config.apiUrl = apiUrl;
  saveConfig(config);
}

/**
 * Get the current organization ID
 *
 * @returns Organization ID or undefined
 */
export function getOrgId(): string | undefined {
  const config = loadConfig();
  return config.orgId;
}

/**
 * Set the current organization ID
 *
 * @param orgId - Organization ID to store
 */
export function setOrgId(orgId: string): void {
  const config = loadConfig();
  config.orgId = orgId;
  saveConfig(config);
}

/**
 * Clear all stored authentication data
 */
export function clearAuth(): void {
  try {
    if (existsSync(CONFIG_FILE)) {
      unlinkSync(CONFIG_FILE);
    }
  } catch {
    // Ignore errors when clearing
  }
}

/**
 * Check if the user is authenticated
 *
 * @returns true if an API key is stored
 */
export function isAuthenticated(): boolean {
  const apiKey = getApiKey();
  return apiKey !== undefined && apiKey.length > 0;
}

/**
 * Get the config directory path (for display purposes)
 *
 * @returns Path to config directory
 */
export function getConfigDir(): string {
  return CONFIG_DIR;
}

/**
 * Get the config file path (for display purposes)
 *
 * @returns Path to config file
 */
export function getConfigFile(): string {
  return CONFIG_FILE;
}
